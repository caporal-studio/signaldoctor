import type { CanonicalEvent } from '@signaldoctor/schema';
import { classifyReconciliation } from './checks.js';
import type { ReconRecord, ReconSettings, ReconStatus, ReconCheckResult } from './types.js';

export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string };

export type ReconStore = {
  getProjectSettings(projectId: string): Promise<ReconSettings>;
  upsertReconciliationSide(input: {
    projectId: string; orderId: string; side: 'backend' | 'browser';
    eventId: string; value: number | null; occurredAt: string;
  }): Promise<ReconRecord>;
  setReconciliationStatus(projectId: string, orderId: string, status: ReconStatus): Promise<void>;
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
  // Persist the derived status when we have a terminal classification.
  // Within-window pending states classify to null; record a pending status so the
  // sweep can find it. We use the merged record's presence to pick the pending status.
  const status: ReconStatus = result
    ? result.status
    : merged.hasBackend && merged.hasBrowser
      ? 'matched'
      : merged.hasBackend
        ? 'orphan_backend'
        : 'orphan_browser';
  await store.setReconciliationStatus(job.projectId, job.event.order_id, status);

  return result;
}
