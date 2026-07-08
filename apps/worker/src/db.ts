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
      `SELECT backend_is_source_of_truth, reconciliation_window_minutes, value_mismatch_tolerance
       FROM project_settings WHERE project_id = $1`,
      [projectId],
    );
    const r = rows[0] ?? {};
    return {
      backendIsSourceOfTruth: r.backend_is_source_of_truth ?? false,
      reconciliationWindowMinutes: r.reconciliation_window_minutes ?? 60,
      valueMismatchTolerance: Number(r.value_mismatch_tolerance ?? 0.01),
    };
  },

  async upsertReconciliationSide(input) {
    const col = input.side === 'backend' ? 'backend_event_id' : 'browser_event_id';
    const valCol = input.side === 'backend' ? 'backend_value' : 'browser_value';
    const { rows } = await pool.query(
      `INSERT INTO reconciliations (project_id, order_id, status, ${col}, ${valCol}, first_seen_at)
       VALUES ($1,$2,'pending',$3,$4,$5)
       ON CONFLICT (project_id, order_id) DO UPDATE
         SET ${col} = EXCLUDED.${col}, ${valCol} = EXCLUDED.${valCol}
       RETURNING order_id, backend_event_id, browser_event_id, backend_value, browser_value, first_seen_at`,
      [input.projectId, input.orderId, input.eventId, input.value, input.occurredAt],
    );
    const row = rows[0];
    return {
      orderId: row.order_id,
      backendValue: row.backend_value === null ? null : Number(row.backend_value),
      browserValue: row.browser_value === null ? null : Number(row.browser_value),
      hasBackend: row.backend_event_id !== null,
      hasBrowser: row.browser_event_id !== null,
      firstSeenAt: new Date(row.first_seen_at).toISOString(),
    };
  },

  async setReconciliationStatus(projectId, orderId, status) {
    await pool.query(
      `UPDATE reconciliations SET status = $3, reconciled_at = now()
       WHERE project_id = $1 AND order_id = $2`,
      [projectId, orderId, status],
    );
  },

  async listUnresolvedReconciliations(projectId) {
    // one-sided rows not yet moved to a terminal orphan/mismatch status
    const { rows } = await pool.query(
      `SELECT order_id, backend_event_id, browser_event_id, backend_value, browser_value, first_seen_at
       FROM reconciliations
       WHERE project_id = $1
         AND status NOT IN ('orphan_backend','orphan_browser','value_mismatch','matched')`,
      [projectId],
    );
    return rows.map((row) => ({
      orderId: row.order_id,
      backendValue: row.backend_value === null ? null : Number(row.backend_value),
      browserValue: row.browser_value === null ? null : Number(row.browser_value),
      hasBackend: row.backend_event_id !== null,
      hasBrowser: row.browser_event_id !== null,
      firstSeenAt: new Date(row.first_seen_at).toISOString(),
    }));
  },

  async insertReconIncident(i) {
    await pool.query(
      `INSERT INTO incidents (project_id, event_id, check_name, severity, title, evidence)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [i.projectId, i.checkName, i.severity, i.title, JSON.stringify(i.evidence)],
    );
  },
};
