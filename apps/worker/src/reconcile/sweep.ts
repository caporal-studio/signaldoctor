import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { classifyReconciliation } from './checks.js';
import type { ReconRecord, BaseReconSettings, PersistedStatus } from './types.js';

export type { ReconRecord, ReconStatus } from './types.js';
export type ReconSettings = BaseReconSettings;

export type IncidentInput = {
  projectId: string;
  matchKey: string;
  checkName: string;
  severity: string;
  title: string;
  evidence: Record<string, unknown>;
};

export type SweepStore = {
  getProjectSettings(projectId: string): Promise<BaseReconSettings>;
  listUnresolvedReconciliations(projectId: string): Promise<{ rec: ReconRecord; eventName: string }[]>;
  setReconciliationStatus(projectId: string, matchKey: string, status: PersistedStatus): Promise<void>;
  insertReconIncident(i: IncidentInput): Promise<void>;
};

export async function runSweep(
  projectId: string,
  store: SweepStore,
  plan: TrackingPlan,
  nowIso: string,
): Promise<{ flagged: number }> {
  const base = await store.getProjectSettings(projectId);
  const entries = await store.listUnresolvedReconciliations(projectId);
  let flagged = 0;
  for (const { rec, eventName } of entries) {
    const spec = plan.events[eventName]?.reconcile;
    if (!spec) continue;
    const settings = { ...base, compare: spec.compare, webOriginated: spec.web_originated };
    const result = classifyReconciliation(rec, settings, nowIso);
    if (!result || !result.checkName) continue;
    await store.insertReconIncident({
      projectId,
      matchKey: rec.matchKey,
      checkName: result.checkName,
      severity: result.severity,
      title: result.title,
      evidence: result.evidence,
    });
    await store.setReconciliationStatus(projectId, rec.matchKey, result.status);
    flagged += 1;
  }
  return { flagged };
}
