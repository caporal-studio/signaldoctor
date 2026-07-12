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
  match_key: string;
  status: string;
  backend_fields: Record<string, unknown> | null;
  browser_fields: Record<string, unknown> | null;
  first_seen_at: string;
};

const RECON_LABELS: Record<string, string> = {
  matched: 'Reconciliado',
  orphan_backend: 'Compra sem evento de browser',
  orphan_browser: 'Evento sem pedido real',
  field_mismatch: 'Divergência de campos',
};

export function formatReconStatus(status: string): string {
  return RECON_LABELS[status] ?? status;
}

export async function listReconciliations(): Promise<ReconciliationRow[]> {
  // order_id is the generic match-key column (0.3); backend/browser_fields are JSONB.
  const { rows } = await getPool().query(
    `SELECT order_id AS match_key, status, backend_fields, browser_fields, first_seen_at
     FROM reconciliations ORDER BY first_seen_at DESC LIMIT 200`,
  );
  return rows as ReconciliationRow[];
}

export async function reconciliationSummary(): Promise<{
  total: number; matched: number; orphan_backend: number; orphan_browser: number; field_mismatch: number;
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
    field_mismatch: by.field_mismatch ?? 0,
  };
}

export type DiscoveredEventRow = { event_name: string; observed_fields: string[]; count: string; last_seen_at: string };

export async function listDiscoveredEvents(): Promise<DiscoveredEventRow[]> {
  const { rows } = await getPool().query(
    `SELECT event_name, observed_fields, count, last_seen_at
     FROM discovered_events ORDER BY count DESC LIMIT 200`,
  );
  return rows as DiscoveredEventRow[];
}

export type FieldStatRow = { event_name: string; field: string; window_start: string; total: string; missing: string };

export function missingRate(row: { total: string; missing: string }): number {
  const t = Number(row.total);
  return t === 0 ? 0 : Number(row.missing) / t;
}

export async function listFieldStats(): Promise<FieldStatRow[]> {
  const { rows } = await getPool().query(
    `SELECT event_name, field, window_start, total, missing
     FROM field_stats ORDER BY window_start DESC LIMIT 500`,
  );
  return rows as FieldStatRow[];
}

export type HourlyCountRow = { event_name: string; hour_start: string; count: string };

export async function listHourlyCounts(): Promise<HourlyCountRow[]> {
  const { rows } = await getPool().query(
    `SELECT event_name, hour_start, count
     FROM hourly_event_counts ORDER BY hour_start DESC LIMIT 500`,
  );
  return rows as HourlyCountRow[];
}

export type VolumeBaselineRow = { event_name: string; dow: string; hour: string; avg_count: string; sample_count: string };

export async function listVolumeBaseline(): Promise<VolumeBaselineRow[]> {
  const { rows } = await getPool().query(
    `SELECT event_name, dow, hour, avg_count, sample_count
     FROM volume_baseline ORDER BY event_name, dow, hour`,
  );
  return rows as VolumeBaselineRow[];
}

export function volumeDropRatio(count: number, avg: number): number {
  return avg === 0 ? 0 : count / avg;
}
