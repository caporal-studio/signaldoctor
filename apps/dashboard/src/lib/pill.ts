export type PillKind = 'critical' | 'warning' | 'ok' | 'info';

export function pillKindForSeverity(sev: string): PillKind {
  if (sev === 'critical') return 'critical';
  if (sev === 'warning') return 'warning';
  return 'info';
}

export function pillKindForReconStatus(status: string): PillKind {
  if (status === 'matched') return 'ok';
  if (status === 'orphan_backend' || status === 'orphan_browser' || status === 'field_mismatch') return 'critical';
  return 'info';
}
