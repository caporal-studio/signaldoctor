import pg from 'pg';
import type { Store, EventJob, IncidentRow } from './process.js';
import type { SweepStore } from './reconcile/sweep.js';
import type { FieldEvalStore } from './fieldstats/evaluate.js';
import type { VolumeEvalStore } from './volume/evaluate.js';
import type { DestinationEvalStore } from './expected/evaluate.js';
import type { NotifyStore } from './alerts/notify.js';
import type { DestinationRow } from './expected/complement.js';
import { MAX_ATTEMPTS } from './alerts/notify.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

// Row-level security does not apply to superusers or BYPASSRLS roles. In production
// multi-project mode, refuse to run queries over such a connection instead of silently
// losing the second wall between projects.
let roleChecked: Promise<void> | undefined;
async function assertRlsApplies(client: pg.PoolClient): Promise<void> {
  if (process.env.NODE_ENV !== 'production' || process.env.MULTI_PROJECT !== 'true') return;
  roleChecked ??= client
    .query(`SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`)
    .then(({ rows }) => {
      if (rows[0]?.bypass) {
        throw new Error(
          'The database role bypasses row-level security. In multi-project production mode, connect as the ' +
            'non-privileged signaldoctor_app role (db/init/roles/app_role.sql, docs/MULTI_PROJECT.md).',
        );
      }
    })
    .catch((e) => { roleChecked = undefined; throw e; });
  return roleChecked;
}

// Every per-project query runs in a transaction that first sets app.project_id. Row-level
// security (db/init/008_row_level_security.sql) only shows and accepts rows of that project, so
// a query that forgot its WHERE project_id = ... still cannot read or write another project.
export async function scoped<R extends pg.QueryResultRow = pg.QueryResultRow>(
  projectId: string,
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  const client = await pool.connect();
  try {
    await assertRlsApplies(client);
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.project_id', $1, true)`, [projectId]);
    const result = await client.query<R>(sql, params);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function listActiveProjects(): Promise<string[]> {
  const { rows } = await pool.query(`SELECT id FROM projects WHERE active = true ORDER BY id`);
  return rows.map((r) => r.id as string);
}

export async function fetchStoredPlan(projectId: string): Promise<string | null> {
  const { rows } = await scoped(projectId, `SELECT yaml FROM project_plans WHERE project_id = $1`, [projectId]);
  return rows[0]?.yaml ?? null;
}

function destinationRow(r: pg.QueryResultRow): DestinationRow {
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    eventName: r.event_name ?? null,
    hourStart: iso(r.hour_start),
    baseReceivedAt: iso(r.base_received_at),
    baseOrigin: r.base_origin ?? null,
    complementReceivedAt: iso(r.complement_received_at),
    complementOrigin: r.complement_origin ?? null,
    observed: r.observed ?? [],
    state: r.state,
  };
}

export const pgStore: Store & SweepStore & FieldEvalStore & VolumeEvalStore & DestinationEvalStore & NotifyStore = {
  async getAlertSettings(projectId) {
    const { rows } = await scoped(projectId,
      `SELECT enabled, min_severity, slack_webhook_encrypted, enabled_at FROM project_alert_settings WHERE project_id = $1`, [projectId]);
    const r = rows[0];
    if (!r) return null;
    return { enabled: r.enabled, minSeverity: r.min_severity, slackWebhookEncrypted: r.slack_webhook_encrypted,
      enabledAt: r.enabled_at ? new Date(r.enabled_at).toISOString() : null };
  },

  async listPendingNotifications(projectId, since, limit) {
    const { rows } = await scoped(projectId,
      `SELECT id::text, check_name, severity, title, first_seen FROM incidents
       WHERE project_id = $1 AND notified_at IS NULL AND first_seen >= $2 AND notify_attempts < $3
       ORDER BY first_seen LIMIT $4`, [projectId, since, MAX_ATTEMPTS, limit]);
    return rows.map((r) => ({ id: r.id, checkName: r.check_name, severity: r.severity, title: r.title, firstSeen: new Date(r.first_seen).toISOString() }));
  },

  async markNotified(projectId, ids) {
    await scoped(projectId, `UPDATE incidents SET notified_at = now() WHERE project_id = $1 AND id = ANY($2::uuid[])`, [projectId, ids]);
  },

  async markNotifyFailed(projectId, ids) {
    await scoped(projectId, `UPDATE incidents SET notify_attempts = notify_attempts + 1 WHERE project_id = $1 AND id = ANY($2::uuid[])`, [projectId, ids]);
  },

  async insertEvent(job: EventJob): Promise<string> {
    const { rows } = await scoped(job.projectId, 
      `INSERT INTO events (project_id, event_name, event_type, occurred_at, received_at, order_id, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        job.projectId,
        job.event.event_name,
        job.event.event_type,
        job.event.timestamp,
        job.receivedAt,
        job.event.order_id ?? null,
        JSON.stringify(job.event),
      ],
    );
    return rows[0].id as string;
  },

  async findRecentByOrderId(projectId, orderId, excludeEventId, match) {
    const { rows } = await scoped(projectId, 
      `SELECT order_id, received_at, event_name, COALESCE(payload->>'source', 'browser') AS source,
              payload->>'status' AS status
       FROM events
       WHERE project_id = $1 AND order_id = $2 AND id <> $3
         AND event_name = $4 AND COALESCE(payload->>'source', 'browser') = $5
       ORDER BY received_at DESC LIMIT 1`,
      [projectId, orderId, excludeEventId, match.eventName, match.source],
    );
    if (rows.length === 0) return null;
    return {
      order_id: rows[0].order_id,
      received_at: new Date(rows[0].received_at).toISOString(),
      event_name: rows[0].event_name,
      source: rows[0].source,
      status: rows[0].status ?? undefined,
    };
  },

  async insertIncident(i: IncidentRow): Promise<void> {
    await scoped(i.projectId, 
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [i.projectId, i.eventId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async getProjectSettings(projectId) {
    const { rows } = await scoped(projectId, 
      `SELECT backend_is_source_of_truth, reconciliation_window_minutes
       FROM project_settings WHERE project_id = $1`,
      [projectId],
    );
    const r = rows[0] ?? {};
    return {
      backendIsSourceOfTruth: r.backend_is_source_of_truth ?? false,
      reconciliationWindowMinutes: r.reconciliation_window_minutes ?? 60,
    };
  },

  // NOTE: `order_id` is the existing PK column and now stores the generic match key
  // (configurable per-event via the tracking plan's `reconcile.match_key`).
  async upsertReconciliationSide(input) {
    const col = input.side === 'backend' ? 'backend_event_id' : 'browser_event_id';
    const fieldsCol = input.side === 'backend' ? 'backend_fields' : 'browser_fields';
    const { rows } = await scoped(input.projectId, 
      `INSERT INTO reconciliations (project_id, order_id, event_name, status, ${col}, ${fieldsCol}, first_seen_at)
       VALUES ($1,$2,$3,'pending',$4,$5,$6)
       ON CONFLICT (project_id, order_id) DO UPDATE
         SET ${col} = EXCLUDED.${col}, ${fieldsCol} = EXCLUDED.${fieldsCol}, event_name = EXCLUDED.event_name
       RETURNING order_id, event_name, backend_event_id, browser_event_id, backend_fields, browser_fields, first_seen_at, status`,
      [input.projectId, input.matchKey, input.eventName ?? null, input.eventId, JSON.stringify(input.fields), input.occurredAt],
    );
    const row = rows[0];
    return {
      matchKey: row.order_id,
      backendFields: row.backend_fields ?? null,
      browserFields: row.browser_fields ?? null,
      hasBackend: row.backend_event_id !== null,
      hasBrowser: row.browser_event_id !== null,
      firstSeenAt: new Date(row.first_seen_at).toISOString(),
      previousStatus: row.status,
    };
  },

  async resolveReconIncident(projectId, matchKey, checkName) {
    await scoped(projectId, 
      `UPDATE incidents SET status = 'resolved'
       WHERE project_id = $1 AND check_name = $3 AND evidence->>'match_key' = $2 AND status = 'open'`,
      [projectId, matchKey, checkName],
    );
  },

  async setReconciliationStatus(projectId, matchKey, status) {
    await scoped(projectId, 
      `UPDATE reconciliations SET status = $3, reconciled_at = now()
       WHERE project_id = $1 AND order_id = $2`,
      [projectId, matchKey, status],
    );
  },

  async listUnresolvedReconciliations(projectId) {
    // one-sided rows not yet moved to a terminal orphan/mismatch/matched status
    const { rows } = await scoped(projectId, 
      `SELECT order_id, event_name, backend_event_id, browser_event_id, backend_fields, browser_fields, first_seen_at
       FROM reconciliations
       WHERE project_id = $1
         AND status NOT IN ('orphan_backend','orphan_browser','field_mismatch','matched')`,
      [projectId],
    );
    return rows.map((row) => ({
      rec: {
        matchKey: row.order_id,
        backendFields: row.backend_fields ?? null,
        browserFields: row.browser_fields ?? null,
        hasBackend: row.backend_event_id !== null,
        hasBrowser: row.browser_event_id !== null,
        firstSeenAt: new Date(row.first_seen_at).toISOString(),
      },
      eventName: row.event_name as string,
    }));
  },

  async insertReconIncident(i) {
    await scoped(i.projectId, 
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async recordDiscovery(projectId, eventName, fields) {
    await scoped(projectId, 
      `INSERT INTO discovered_events (project_id, event_name, observed_fields, count, last_seen_at)
       VALUES ($1,$2,$3::jsonb,1,now())
       ON CONFLICT (project_id, event_name) DO UPDATE SET
         observed_fields = COALESCE((
           SELECT jsonb_agg(DISTINCT f) FROM jsonb_array_elements_text(
             discovered_events.observed_fields || EXCLUDED.observed_fields) AS f
         ), '[]'::jsonb),
         count = discovered_events.count + 1,
         last_seen_at = now()`,
      [projectId, eventName, JSON.stringify(fields)],
    );
  },

  async recordFieldStats(input) {
    await scoped(input.projectId, 
      `INSERT INTO field_stats (project_id, event_name, field, window_start, total, missing)
       VALUES ($1,$2,$3,$4,1,$5)
       ON CONFLICT (project_id, event_name, field, window_start)
       DO UPDATE SET total = field_stats.total + 1, missing = field_stats.missing + EXCLUDED.missing`,
      [input.projectId, input.eventName, input.field, input.windowStart, input.missing ? 1 : 0],
    );
  },

  async listClosedUnalertedWindows(projectId, nowIso) {
    // Returns ALL unalerted windows. The caller (runFieldEvaluation) knows each event's
    // window_minutes and decides whether a window is actually closed (window_start +
    // window_minutes <= now) — the SQL can't, because field_stats doesn't store the window size.
    // Unalerted rows are naturally bounded: once a window closes and is evaluated, it's marked
    // alerted and drops out of this set. nowIso is accepted for signature stability.
    void nowIso;
    const { rows } = await scoped(projectId, 
      `SELECT event_name, field, window_start, total, missing
       FROM field_stats
       WHERE project_id = $1 AND alerted = false
       ORDER BY window_start`,
      [projectId],
    );
    return rows.map((r) => ({
      eventName: r.event_name,
      field: r.field,
      windowStart: new Date(r.window_start).toISOString(),
      total: Number(r.total),
      missing: Number(r.missing),
    }));
  },

  async getPreviousWindowRate(projectId, eventName, field, prevWindowStart) {
    const { rows } = await scoped(projectId, 
      `SELECT total, missing FROM field_stats
       WHERE project_id=$1 AND event_name=$2 AND field=$3 AND window_start=$4`,
      [projectId, eventName, field, prevWindowStart],
    );
    if (rows.length === 0 || Number(rows[0].total) === 0) return 0;
    return Number(rows[0].missing) / Number(rows[0].total);
  },

  async markWindowAlerted(projectId, eventName, field, windowStart) {
    await scoped(projectId, 
      `UPDATE field_stats SET alerted = true
       WHERE project_id=$1 AND event_name=$2 AND field=$3 AND window_start=$4`,
      [projectId, eventName, field, windowStart],
    );
  },

  async insertFieldIncident(i) {
    // field_break incidents are not tied to a single event → event_id NULL (mirrors insertReconIncident).
    await scoped(i.projectId, 
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async pruneFieldStats(projectId, olderThanDays) {
    await scoped(projectId, 
      `DELETE FROM field_stats WHERE project_id=$1 AND window_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
  },

  async recordHourlyEvent(input) {
    await scoped(input.projectId, 
      `INSERT INTO hourly_event_counts (project_id, event_name, hour_start, count)
       VALUES ($1,$2,$3,1)
       ON CONFLICT (project_id, event_name, hour_start)
       DO UPDATE SET count = hourly_event_counts.count + 1`,
      [input.projectId, input.eventName, input.hourStart],
    );
  },

  async listUnevaluatedHours(projectId) {
    const { rows } = await scoped(projectId, 
      `SELECT event_name, hour_start, count FROM hourly_event_counts
       WHERE project_id=$1 AND evaluated=false ORDER BY hour_start`,
      [projectId],
    );
    return rows.map((r) => ({ eventName: r.event_name, hourStart: new Date(r.hour_start).toISOString(), count: Number(r.count) }));
  },

  async getBaseline(projectId, eventName, dow, hour) {
    const { rows } = await scoped(projectId, 
      `SELECT avg_count, sample_count FROM volume_baseline
       WHERE project_id=$1 AND event_name=$2 AND dow=$3 AND hour=$4`,
      [projectId, eventName, dow, hour],
    );
    if (rows.length === 0) return { avgCount: 0, sampleCount: 0 };
    return { avgCount: Number(rows[0].avg_count), sampleCount: Number(rows[0].sample_count) };
  },

  async upsertBaseline(projectId, eventName, dow, hour, avgCount, sampleCount) {
    await scoped(projectId, 
      `INSERT INTO volume_baseline (project_id, event_name, dow, hour, avg_count, sample_count)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (project_id, event_name, dow, hour)
       DO UPDATE SET avg_count = EXCLUDED.avg_count, sample_count = EXCLUDED.sample_count`,
      [projectId, eventName, dow, hour, avgCount, sampleCount],
    );
  },

  async markHourEvaluated(projectId, eventName, hourStart) {
    await scoped(projectId, 
      `UPDATE hourly_event_counts SET evaluated=true WHERE project_id=$1 AND event_name=$2 AND hour_start=$3`,
      [projectId, eventName, hourStart],
    );
  },

  async insertVolumeIncident(i) {
    // volume_drop incidents are not tied to a single event → event_id NULL (mirrors insertFieldIncident).
    await scoped(i.projectId, 
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async pruneVolumeData(projectId, olderThanDays) {
    // Only hourly_event_counts is pruned — volume_baseline is the small learned memory (~168 rows/event), kept forever.
    await scoped(projectId, 
      `DELETE FROM hourly_event_counts WHERE project_id=$1 AND hour_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
  },

  async recordEventDestinations(input) {
    for (const destination of input.destinations) {
      await scoped(input.projectId, 
        `INSERT INTO event_destinations (project_id, event_name, destination, hour_start, count)
         VALUES ($1,$2,$3,$4,1)
         ON CONFLICT (project_id, event_name, destination, hour_start)
         DO UPDATE SET count = event_destinations.count + 1`,
        [input.projectId, input.eventName, destination, input.hourStart],
      );
    }
  },

  async recordDestinationWindow(input) {
    const col = input.correlated ? 'correlated_total' : 'total';
    await scoped(input.projectId,
      `INSERT INTO destination_windows (project_id, event_name, hour_start, ${col}) VALUES ($1,$2,$3,1)
       ON CONFLICT (project_id, event_name, hour_start) DO UPDATE SET ${col} = destination_windows.${col} + 1`,
      [input.projectId, input.eventName, input.hourStart]);
  },

  async listUnevaluatedDestinationWindows(projectId) {
    const { rows } = await scoped(projectId,
      `SELECT event_name, hour_start, total, correlated_total FROM destination_windows
       WHERE project_id = $1 AND evaluated = false ORDER BY hour_start`, [projectId]);
    return rows.map((r) => ({
      eventName: r.event_name, hourStart: new Date(r.hour_start).toISOString(),
      total: Number(r.total), correlatedTotal: Number(r.correlated_total ?? 0),
    }));
  },

  async getCorrelatedStats(projectId, eventName, hourStart, destinations) {
    const { rows } = await scoped(projectId,
      `SELECT d.destination,
              count(*) FILTER (WHERE e.state = 'applied')::int AS applied,
              count(*) FILTER (WHERE e.state = 'applied' AND d.destination = ANY (e.observed))::int AS seen,
              count(*) FILTER (WHERE e.state = 'applied' AND NOT (d.destination = ANY (e.observed))
                                AND (d.destination = ANY (e.ambiguous) OR e.partial))::int AS unknown
         FROM unnest($4::text[]) AS d(destination)
         LEFT JOIN destination_events e
           ON e.project_id = $1 AND e.event_name = $2 AND e.hour_start = $3 AND e.base_received_at IS NOT NULL
        GROUP BY d.destination`,
      [projectId, eventName, hourStart, destinations]);
    const seen: Record<string, number> = {};
    const unknown: Record<string, number> = {};
    let applied = 0;
    for (const r of rows) {
      seen[r.destination] = Number(r.seen);
      unknown[r.destination] = Number(r.unknown);
      applied = Math.max(applied, Number(r.applied));
    }
    return { applied, seen, unknown };
  },

  async upsertDestinationBase(i) {
    const { rows } = await scoped(i.projectId,
      `INSERT INTO destination_events (project_id, event_id, event_name, hour_start, base_received_at, base_origin)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (project_id, event_id) DO UPDATE
         SET event_name = EXCLUDED.event_name, hour_start = EXCLUDED.hour_start,
             base_received_at = EXCLUDED.base_received_at, base_origin = EXCLUDED.base_origin
         WHERE destination_events.base_received_at IS NULL
       RETURNING *`,
      [i.projectId, i.eventId, i.eventName, i.hourStart, i.receivedAt, i.origin ?? null]);
    return rows[0] ? destinationRow(rows[0]) : null;
  },

  async upsertDestinationComplement(i) {
    const c = i.complement;
    const { rows } = await scoped(i.projectId,
      `INSERT INTO destination_events (project_id, event_id, complement_received_at, complement_origin, observed, ambiguous, partial)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (project_id, event_id) DO UPDATE SET
         extra_complements = destination_events.extra_complements
           + CASE WHEN destination_events.complement_received_at IS NULL THEN 0 ELSE 1 END,
         complement_origin = CASE WHEN destination_events.complement_received_at IS NULL
           THEN EXCLUDED.complement_origin ELSE destination_events.complement_origin END,
         observed = CASE WHEN destination_events.complement_received_at IS NULL
           THEN EXCLUDED.observed ELSE destination_events.observed END,
         ambiguous = CASE WHEN destination_events.complement_received_at IS NULL
           THEN EXCLUDED.ambiguous ELSE destination_events.ambiguous END,
         partial = CASE WHEN destination_events.complement_received_at IS NULL
           THEN EXCLUDED.partial ELSE destination_events.partial END,
         complement_received_at = COALESCE(destination_events.complement_received_at, EXCLUDED.complement_received_at)
       RETURNING *`,
      [i.projectId, c.event_id, i.receivedAt, i.origin ?? null, c.destinations, c.ambiguous, c.partial]);
    const r = rows[0];
    // A second complement for the same event only bumps extra_complements; the first one stands.
    const first = Number(r.extra_complements) === 0;
    return { row: destinationRow(r), first };
  },

  async settleDestinationEvent(projectId, eventId, state, reason) {
    const { rows } = await scoped(projectId,
      `UPDATE destination_events SET state = $3, ignored_reason = $4
        WHERE project_id = $1 AND event_id = $2 AND state = 'pending' RETURNING event_id`,
      [projectId, eventId, state, reason ?? null]);
    return rows.length > 0;
  },

  async getDestinationCount(projectId, eventName, destination, hourStart) {
    const { rows } = await scoped(projectId,
      `SELECT count FROM event_destinations
       WHERE project_id = $1 AND event_name = $2 AND destination = $3 AND hour_start = $4`,
      [projectId, eventName, destination, hourStart]);
    return Number(rows[0]?.count ?? 0);
  },

  async markDestinationWindowEvaluated(projectId, eventName, hourStart) {
    await scoped(projectId,
      `UPDATE destination_windows SET evaluated = true WHERE project_id = $1 AND event_name = $2 AND hour_start = $3`,
      [projectId, eventName, hourStart]);
  },

  async pruneEventDestinations(projectId, olderThanDays) {
    await scoped(projectId, 
      `DELETE FROM event_destinations WHERE project_id=$1 AND hour_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
    await scoped(projectId,
      `DELETE FROM destination_windows WHERE project_id=$1 AND hour_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
    // Complements whose base never arrived have no hour; they expire by reception time.
    await scoped(projectId,
      `DELETE FROM destination_events WHERE project_id=$1
         AND COALESCE(hour_start, complement_received_at) < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
  },
};
