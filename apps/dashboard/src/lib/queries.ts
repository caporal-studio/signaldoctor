import { scopedQuery } from './db.js';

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

export async function listIncidents(projectId: string): Promise<IncidentRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT id, check_name, severity, title, status, last_seen, evidence
     FROM incidents WHERE project_id = $1 ORDER BY last_seen DESC LIMIT 100`,
    [projectId],
  );
  return rows as IncidentRow[];
}

export async function listEvents(projectId: string): Promise<EventRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT id, event_name, event_type, order_id, received_at, payload
     FROM events WHERE project_id = $1 ORDER BY received_at DESC LIMIT 100`,
    [projectId],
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

export async function listReconciliations(projectId: string): Promise<ReconciliationRow[]> {
  // order_id is the generic match-key column (0.3); backend/browser_fields are JSONB.
  const { rows } = await scopedQuery(projectId, 
    `SELECT order_id AS match_key, status, backend_fields, browser_fields, first_seen_at
     FROM reconciliations WHERE project_id = $1 ORDER BY first_seen_at DESC LIMIT 200`,
    [projectId],
  );
  return rows as ReconciliationRow[];
}

export async function reconciliationSummary(projectId: string): Promise<{
  total: number; matched: number; orphan_backend: number; orphan_browser: number; field_mismatch: number;
}> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT status, count(*)::int AS n FROM reconciliations WHERE project_id = $1 GROUP BY status`,
    [projectId],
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

export async function listDiscoveredEvents(projectId: string): Promise<DiscoveredEventRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT event_name, observed_fields, count, last_seen_at
     FROM discovered_events WHERE project_id = $1 ORDER BY count DESC LIMIT 200`,
    [projectId],
  );
  return rows as DiscoveredEventRow[];
}

export type FieldStatRow = { event_name: string; field: string; window_start: string; total: string; missing: string };

export function missingRate(row: { total: string; missing: string }): number {
  const t = Number(row.total);
  return t === 0 ? 0 : Number(row.missing) / t;
}

export async function listFieldStats(projectId: string): Promise<FieldStatRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT event_name, field, window_start, total, missing
     FROM field_stats WHERE project_id = $1 ORDER BY window_start DESC LIMIT 500`,
    [projectId],
  );
  return rows as FieldStatRow[];
}

export type HourlyCountRow = { event_name: string; hour_start: string; count: string };

export async function listHourlyCounts(projectId: string): Promise<HourlyCountRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT event_name, hour_start, count
     FROM hourly_event_counts WHERE project_id = $1 ORDER BY hour_start DESC LIMIT 500`,
    [projectId],
  );
  return rows as HourlyCountRow[];
}

export type VolumeBaselineRow = { event_name: string; dow: string; hour: string; avg_count: string; sample_count: string };

export async function listVolumeBaseline(projectId: string): Promise<VolumeBaselineRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT event_name, dow, hour, avg_count, sample_count
     FROM volume_baseline WHERE project_id = $1 ORDER BY event_name, dow, hour`,
    [projectId],
  );
  return rows as VolumeBaselineRow[];
}

export function volumeDropRatio(count: number, avg: number): number {
  return avg === 0 ? 0 : count / avg;
}

// The dashboard has no tracking plan, so it evaluates against the schema defaults
// (mirrors monitorVolumeSchema in @signaldoctor/tracking-plan). Keep in sync if those change.
const VOLUME_MIN_SAMPLES = 2;
const VOLUME_DROP_THRESHOLD = 0.4;

export type AnnotatedHourlyCount = {
  event_name: string;
  hour_start: string;
  count: number;
  expected: number | null; // learned avg for this slice, null if no active baseline yet
  ratio: number | null; // count / expected, null when not comparable
  status: 'drop' | 'ok' | 'learning'; // learning = slice below min_samples (not yet trustworthy)
};

// Joins each hourly count to the learned baseline of its (UTC dow × hour) slice and flags drops.
// A row is a `drop` when the slice is active (sample_count >= min_samples) AND its volume fell below
// drop_threshold × the expected average — the same rule runVolumeEvaluation fires an incident on.
export function annotateHourlyCounts(
  counts: HourlyCountRow[],
  baseline: VolumeBaselineRow[],
): AnnotatedHourlyCount[] {
  const bySlice = new Map<string, VolumeBaselineRow>();
  for (const b of baseline) bySlice.set(`${b.event_name}|${b.dow}|${b.hour}`, b);

  return counts.map((c) => {
    const count = Number(c.count);
    const d = new Date(c.hour_start);
    const slice = bySlice.get(`${c.event_name}|${d.getUTCDay()}|${d.getUTCHours()}`);
    if (!slice) return { event_name: c.event_name, hour_start: c.hour_start, count, expected: null, ratio: null, status: 'ok' };

    const expected = Number(slice.avg_count);
    const active = Number(slice.sample_count) >= VOLUME_MIN_SAMPLES;
    if (!active || expected <= 0) {
      return { event_name: c.event_name, hour_start: c.hour_start, count, expected, ratio: null, status: 'learning' };
    }
    const ratio = volumeDropRatio(count, expected);
    return { event_name: c.event_name, hour_start: c.hour_start, count, expected, ratio, status: ratio < VOLUME_DROP_THRESHOLD ? 'drop' : 'ok' };
  });
}

export type EventDestinationRow = { event_name: string; destination: string; hour_start: string; count: string };

export async function listEventDestinations(projectId: string): Promise<EventDestinationRow[]> {
  const { rows } = await scopedQuery(projectId, 
    `SELECT event_name, destination, hour_start, count
     FROM event_destinations WHERE project_id = $1 ORDER BY hour_start DESC LIMIT 500`,
    [projectId],
  );
  return rows as EventDestinationRow[];
}

// Collapse rows to the distinct set of destinations observed per event (v1: observed-only, no "expected").
export function groupDestinationsByEvent(rows: EventDestinationRow[]): { event_name: string; destinations: string[] }[] {
  const byEvent = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!byEvent.has(r.event_name)) byEvent.set(r.event_name, new Set());
    byEvent.get(r.event_name)!.add(r.destination);
  }
  return [...byEvent.entries()].map(([event_name, set]) => ({ event_name, destinations: [...set].sort() }));
}
