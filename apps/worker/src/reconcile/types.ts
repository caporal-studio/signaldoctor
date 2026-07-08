export type ReconStatus = 'matched' | 'orphan_backend' | 'orphan_browser' | 'value_mismatch';
// A row that has not yet reached a terminal classification carries 'pending'.
// The sweep only picks up rows in this non-terminal state; terminal rows are excluded.
export type PersistedStatus = ReconStatus | 'pending';
export type ReconSettings = {
  backendIsSourceOfTruth: boolean;
  reconciliationWindowMinutes: number;
  valueMismatchTolerance: number;
};
// A reconciliation record as seen by the pure logic (both sides may be null).
export type ReconRecord = {
  orderId: string;
  backendValue: number | null;
  browserValue: number | null;
  hasBackend: boolean;
  hasBrowser: boolean;
  firstSeenAt: string; // ISO
};
export type ReconCheckResult = {
  status: ReconStatus;
  checkName: string | null; // null when matched (no incident)
  severity: 'critical' | 'high';
  title: string;
  evidence: Record<string, unknown>;
} | null;
