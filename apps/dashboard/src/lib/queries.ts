import { getPool } from './db.js';

export type IncidentRow = {
  id: string;
  check_name: string;
  severity: string;
  title: string;
  status: string;
  last_seen: string;
  evidence: Record<string, unknown>;
};

export type EventRow = {
  id: string;
  event_name: string;
  event_type: string | null;
  order_id: string | null;
  received_at: string;
  payload: Record<string, unknown>;
};

export function formatIncidentTitle(row: IncidentRow): string {
  const tag = row.severity === 'critical' ? '[CRÍTICO]' : '[AVISO]';
  return `${tag} ${row.title}`;
}

export async function listIncidents(): Promise<IncidentRow[]> {
  const { rows } = await getPool().query(
    `SELECT id, check_name, severity, title, status, last_seen, evidence
     FROM incidents ORDER BY last_seen DESC LIMIT 100`,
  );
  return rows as IncidentRow[];
}

export async function listEvents(): Promise<EventRow[]> {
  const { rows } = await getPool().query(
    `SELECT id, event_name, event_type, order_id, received_at, payload
     FROM events ORDER BY received_at DESC LIMIT 100`,
  );
  return rows as EventRow[];
}
