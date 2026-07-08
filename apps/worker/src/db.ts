import pg from 'pg';
import type { Store, EventJob, IncidentRow } from './process.js';
import type { SweepStore } from './reconcile/sweep.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export const pgStore: Store & SweepStore = {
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

  async findRecentByOrderId(projectId, orderId, excludeEventId) {
    const { rows } = await pool.query(
      `SELECT order_id, received_at FROM events
       WHERE project_id = $1 AND order_id = $2 AND id <> $3
       ORDER BY received_at DESC LIMIT 1`,
      [projectId, orderId, excludeEventId],
    );
    if (rows.length === 0) return null;
    return { order_id: rows[0].order_id, received_at: new Date(rows[0].received_at).toISOString() };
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
       RETURNING order_id, event_name, backend_event_id, browser_event_id, backend_fields, browser_fields, first_seen_at`,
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
    };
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
};
