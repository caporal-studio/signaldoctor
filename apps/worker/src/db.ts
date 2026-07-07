import pg from 'pg';
import type { Store, EventJob, IncidentRow } from './process.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export const pgStore: Store = {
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
};
