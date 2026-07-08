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

export type ReconciliationRow = {
  order_id: string;
  status: string;
  backend_value: string | null;
  browser_value: string | null;
  first_seen_at: string;
};

const RECON_LABELS: Record<string, string> = {
  matched: 'Reconciliado',
  orphan_backend: 'Compra sem evento de browser',
  orphan_browser: 'Evento sem pedido real',
  value_mismatch: 'Divergência de valor',
};

export function formatReconStatus(status: string): string {
  return RECON_LABELS[status] ?? status;
}

export async function listReconciliations(): Promise<ReconciliationRow[]> {
  const { rows } = await getPool().query(
    `SELECT order_id, status, backend_value, browser_value, first_seen_at
     FROM reconciliations ORDER BY first_seen_at DESC LIMIT 200`,
  );
  return rows as ReconciliationRow[];
}

export async function reconciliationSummary(): Promise<{
  total: number; matched: number; orphan_backend: number; orphan_browser: number; value_mismatch: number;
}> {
  const { rows } = await getPool().query(
    `SELECT status, count(*)::int AS n FROM reconciliations GROUP BY status`,
  );
  const by: Record<string, number> = {};
  let total = 0;
  for (const r of rows) { by[r.status] = r.n; total += r.n; }
  return {
    total,
    matched: by.matched ?? 0,
    orphan_backend: by.orphan_backend ?? 0,
    orphan_browser: by.orphan_browser ?? 0,
    value_mismatch: by.value_mismatch ?? 0,
  };
}
