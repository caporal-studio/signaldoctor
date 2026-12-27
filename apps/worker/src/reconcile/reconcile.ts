import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { classifyReconciliation } from './checks.js';
import type { ReconRecord, PersistedStatus, ReconCheckResult, BaseReconSettings } from './types.js';

export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string };

export type { BaseReconSettings };

export type ReconStore = {
  getProjectSettings(projectId: string): Promise<BaseReconSettings>;
  upsertReconciliationSide(input: {
    projectId: string; matchKey: string; side: 'backend' | 'browser';
    eventId: string; fields: Record<string, unknown>; occurredAt: string; eventName?: string;
  }): Promise<ReconRecord>;
  setReconciliationStatus(projectId: string, matchKey: string, status: PersistedStatus): Promise<void>;
  // Closes the open incident of a given check for this match key (the orphan was not one).
  resolveReconIncident?(projectId: string, matchKey: string, checkName: string): Promise<void>;
};

export async function reconcileArrival(
  job: EventJob,
  eventId: string,
  store: ReconStore,
  plan: TrackingPlan,
  nowIso: string,
): Promise<ReconCheckResult> {
  const spec = plan.events[job.event.event_name]?.reconcile;
  if (!spec) return null;
  const record = job.event as unknown as Record<string, unknown>;
  const matchKeyVal = record[spec.match_key];
  if (matchKeyVal === undefined || matchKeyVal === null || matchKeyVal === '') return null;
  const matchKey = String(matchKeyVal);

  const base = await store.getProjectSettings(job.projectId);
  const side = job.event.source === 'backend' ? 'backend' : 'browser';
  const fields: Record<string, unknown> = {};
  for (const c of spec.compare) fields[c.field] = record[c.field];

  const merged = await store.upsertReconciliationSide({
    projectId: job.projectId, matchKey, side, eventId, fields, occurredAt: job.receivedAt,
    eventName: job.event.event_name,
  });

  const settings = { ...base, compare: spec.compare, webOriginated: spec.web_originated };
  const result = classifyReconciliation(merged, settings, nowIso);
  // A non-null result is a terminal classification (matched / orphan / mismatch) — persist it.
  // A null result means "not decided yet" (still within the window, or lock off): persist the
  // non-terminal 'pending' status so the sweep's listUnresolvedReconciliations still picks the
  // row up once the window elapses. Persisting a terminal status here would hide the row from
  // the sweep and the orphan would silently never be flagged.
  const status: PersistedStatus = result ? result.status : 'pending';
  await store.setReconciliationStatus(job.projectId, matchKey, status);

  // The browser event arrived after the sweep had already flagged the order as having none
  // (e.g. a tag delayed until the first user interaction). The orphan was wrong: close it, and
  // say the browser side was late, which is a different problem from "never fired".
  if (side === 'browser' && merged.previousStatus === 'orphan_backend' && result) {
    await store.resolveReconIncident?.(job.projectId, matchKey, 'reconcile_orphan_backend');
    return {
      status: result.status,
      checkName: result.checkName ?? 'reconcile_late_browser',
      severity: result.checkName ? result.severity : 'medium',
      title: result.checkName ? result.title : `Evento de browser chegou depois da janela: ${matchKey}`,
      evidence: { ...result.evidence, late_after_orphan: true, first_seen_at: merged.firstSeenAt, browser_received_at: job.receivedAt },
    };
  }
  return result;
}
