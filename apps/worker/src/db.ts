import pg from 'pg';
import type { Store, EventJob, IncidentRow } from './process.js';
import type { SweepStore } from './reconcile/sweep.js';
import type { FieldEvalStore } from './fieldstats/evaluate.js';
import type { VolumeEvalStore } from './volume/evaluate.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export async function listActiveProjects(): Promise<string[]> {
  const { rows } = await pool.query(`SELECT id FROM projects WHERE active = true ORDER BY id`);
  return rows.map((r) => r.id as string);
}

export const pgStore: Store & SweepStore & FieldEvalStore & VolumeEvalStore = {
  async insertEvent(job: EventJob): Promise<string> {
    const { rows } = await pool.query(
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
    const { rows } = await pool.query(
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
    await pool.query(
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [i.projectId, i.eventId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async getProjectSettings(projectId) {
    const { rows } = await pool.query(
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
    const { rows } = await pool.query(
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
    await pool.query(
      `UPDATE incidents SET status = 'resolved'
       WHERE project_id = $1 AND check_name = $3 AND evidence->>'match_key' = $2 AND status = 'open'`,
      [projectId, matchKey, checkName],
    );
  },

  async setReconciliationStatus(projectId, matchKey, status) {
    await pool.query(
      `UPDATE reconciliations SET status = $3, reconciled_at = now()
       WHERE project_id = $1 AND order_id = $2`,
      [projectId, matchKey, status],
    );
  },

  async listUnresolvedReconciliations(projectId) {
    // one-sided rows not yet moved to a terminal orphan/mismatch/matched status
    const { rows } = await pool.query(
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
    await pool.query(
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async recordDiscovery(projectId, eventName, fields) {
    await pool.query(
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
    await pool.query(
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
    const { rows } = await pool.query(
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
    const { rows } = await pool.query(
      `SELECT total, missing FROM field_stats
       WHERE project_id=$1 AND event_name=$2 AND field=$3 AND window_start=$4`,
      [projectId, eventName, field, prevWindowStart],
    );
    if (rows.length === 0 || Number(rows[0].total) === 0) return 0;
    return Number(rows[0].missing) / Number(rows[0].total);
  },

  async markWindowAlerted(projectId, eventName, field, windowStart) {
    await pool.query(
      `UPDATE field_stats SET alerted = true
       WHERE project_id=$1 AND event_name=$2 AND field=$3 AND window_start=$4`,
      [projectId, eventName, field, windowStart],
    );
  },

  async insertFieldIncident(i) {
    // field_break incidents are not tied to a single event → event_id NULL (mirrors insertReconIncident).
    await pool.query(
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async pruneFieldStats(projectId, olderThanDays) {
    await pool.query(
      `DELETE FROM field_stats WHERE project_id=$1 AND window_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
  },

  async recordHourlyEvent(input) {
    await pool.query(
      `INSERT INTO hourly_event_counts (project_id, event_name, hour_start, count)
       VALUES ($1,$2,$3,1)
       ON CONFLICT (project_id, event_name, hour_start)
       DO UPDATE SET count = hourly_event_counts.count + 1`,
      [input.projectId, input.eventName, input.hourStart],
    );
  },

  async listUnevaluatedHours(projectId) {
    const { rows } = await pool.query(
      `SELECT event_name, hour_start, count FROM hourly_event_counts
       WHERE project_id=$1 AND evaluated=false ORDER BY hour_start`,
      [projectId],
    );
    return rows.map((r) => ({ eventName: r.event_name, hourStart: new Date(r.hour_start).toISOString(), count: Number(r.count) }));
  },

  async getBaseline(projectId, eventName, dow, hour) {
    const { rows } = await pool.query(
      `SELECT avg_count, sample_count FROM volume_baseline
       WHERE project_id=$1 AND event_name=$2 AND dow=$3 AND hour=$4`,
      [projectId, eventName, dow, hour],
    );
    if (rows.length === 0) return { avgCount: 0, sampleCount: 0 };
    return { avgCount: Number(rows[0].avg_count), sampleCount: Number(rows[0].sample_count) };
  },

  async upsertBaseline(projectId, eventName, dow, hour, avgCount, sampleCount) {
    await pool.query(
      `INSERT INTO volume_baseline (project_id, event_name, dow, hour, avg_count, sample_count)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (project_id, event_name, dow, hour)
       DO UPDATE SET avg_count = EXCLUDED.avg_count, sample_count = EXCLUDED.sample_count`,
      [projectId, eventName, dow, hour, avgCount, sampleCount],
    );
  },

  async markHourEvaluated(projectId, eventName, hourStart) {
    await pool.query(
      `UPDATE hourly_event_counts SET evaluated=true WHERE project_id=$1 AND event_name=$2 AND hour_start=$3`,
      [projectId, eventName, hourStart],
    );
  },

  async insertVolumeIncident(i) {
    // volume_drop incidents are not tied to a single event → event_id NULL (mirrors insertFieldIncident).
    await pool.query(
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },

  async pruneVolumeData(projectId, olderThanDays) {
    // Only hourly_event_counts is pruned — volume_baseline is the small learned memory (~168 rows/event), kept forever.
    await pool.query(
      `DELETE FROM hourly_event_counts WHERE project_id=$1 AND hour_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
  },

  async recordEventDestinations(input) {
    for (const destination of input.destinations) {
      await pool.query(
        `INSERT INTO event_destinations (project_id, event_name, destination, hour_start, count)
         VALUES ($1,$2,$3,$4,1)
         ON CONFLICT (project_id, event_name, destination, hour_start)
         DO UPDATE SET count = event_destinations.count + 1`,
        [input.projectId, input.eventName, destination, input.hourStart],
      );
    }
  },

  async pruneEventDestinations(projectId, olderThanDays) {
    await pool.query(
      `DELETE FROM event_destinations WHERE project_id=$1 AND hour_start < (now() - ($2 || ' days')::interval)`,
      [projectId, String(olderThanDays)],
    );
  },
};
