import type { CompareField } from '@signaldoctor/tracking-plan';

export type ReconStatus = 'matched' | 'orphan_backend' | 'orphan_browser' | 'field_mismatch';
// A row that has not yet reached a terminal classification carries 'pending'.
// The sweep only picks up rows in this non-terminal state; terminal rows are excluded.
export type PersistedStatus = ReconStatus | 'pending';

export type BaseReconSettings = {
  backendIsSourceOfTruth: boolean;
  reconciliationWindowMinutes: number;
};

export type ReconSettings = BaseReconSettings & {
  compare: CompareField[];
  webOriginated: boolean;
};

// A reconciliation record as seen by the pure logic (both sides may be null).
export type ReconRecord = {
  matchKey: string;
  backendFields: Record<string, unknown> | null;
  browserFields: Record<string, unknown> | null;
  hasBackend: boolean;
  hasBrowser: boolean;
  firstSeenAt: string; // ISO
  // Status the row had before this arrival (absent for a new row).
  previousStatus?: PersistedStatus;
};

export type ReconCheckResult = {
  status: ReconStatus;
  checkName: string | null; // null when matched (no incident)
  severity: 'critical' | 'high' | 'medium';
  title: string;
  evidence: Record<string, unknown>;
} | null;
