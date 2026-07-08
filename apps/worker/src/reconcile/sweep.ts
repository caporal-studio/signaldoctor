import { classifyReconciliation } from './checks.js';
import type { ReconRecord, ReconSettings, PersistedStatus } from './types.js';

export type { ReconRecord, ReconSettings, ReconStatus } from './types.js';

export type IncidentInput = {
  projectId: string;
  orderId: string;
  checkName: string;
  severity: string;
  title: string;
  evidence: Record<string, unknown>;
};

export type SweepStore = {
  getProjectSettings(projectId: string): Promise<ReconSettings>;
  listUnresolvedReconciliations(projectId: string): Promise<ReconRecord[]>;
  setReconciliationStatus(projectId: string, orderId: string, status: PersistedStatus): Promise<void>;
  insertReconIncident(i: IncidentInput): Promise<void>;
};

export async function runSweep(
  projectId: string,
  store: SweepStore,
  nowIso: string,
): Promise<{ flagged: number }> {
  const settings = await store.getProjectSettings(projectId);
  const records = await store.listUnresolvedReconciliations(projectId);
  let flagged = 0;
  for (const rec of records) {
    const result = classifyReconciliation(rec, settings, nowIso);
    if (!result || !result.checkName) continue;
    await store.insertReconIncident({
      projectId,
      orderId: rec.orderId,
      checkName: result.checkName,
      severity: result.severity,
      title: result.title,
      evidence: result.evidence,
    });
    await store.setReconciliationStatus(projectId, rec.orderId, result.status);
    flagged += 1;
  }
  return { flagged };
}
