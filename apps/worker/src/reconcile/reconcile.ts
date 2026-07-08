import type { CanonicalEvent } from '@signaldoctor/schema';
import { classifyReconciliation } from './checks.js';
import type { ReconRecord, ReconSettings, PersistedStatus, ReconCheckResult } from './types.js';

export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string };

export type ReconStore = {
  getProjectSettings(projectId: string): Promise<ReconSettings>;
  upsertReconciliationSide(input: {
    projectId: string; orderId: string; side: 'backend' | 'browser';
    eventId: string; value: number | null; occurredAt: string;
  }): Promise<ReconRecord>;
  setReconciliationStatus(projectId: string, orderId: string, status: PersistedStatus): Promise<void>;
};

const RECONCILABLE_EVENTS = new Set(['purchase_completed']);

export async function reconcileArrival(
  job: EventJob,
  eventId: string,
  store: ReconStore,
  nowIso: string,
): Promise<ReconCheckResult> {
  if (!job.event.order_id || !RECONCILABLE_EVENTS.has(job.event.event_name)) return null;

  const settings = await store.getProjectSettings(job.projectId);
  const side = job.event.source === 'backend' ? 'backend' : 'browser';
  const merged = await store.upsertReconciliationSide({
    projectId: job.projectId,
    orderId: job.event.order_id,
    side,
    eventId,
    value: job.event.value ?? null,
    occurredAt: job.receivedAt,
  });

  const result = classifyReconciliation(merged, settings, nowIso);
  // A non-null result is a terminal classification (matched / orphan / mismatch) — persist it.
  // A null result means "not decided yet" (still within the window, or lock off): persist the
  // non-terminal 'pending' status so the sweep's listUnresolvedReconciliations still picks the
  // row up once the window elapses. Persisting a terminal status here would hide the row from
  // the sweep and the orphan would silently never be flagged.
  const status: PersistedStatus = result ? result.status : 'pending';
  await store.setReconciliationStatus(job.projectId, job.event.order_id, status);

  return result;
}
