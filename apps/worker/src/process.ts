import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { checkMissingRequiredField } from './checks/missing-required-field.js';
import { checkDuplicateEvent } from './checks/duplicate-event.js';
import { reconcileArrival } from './reconcile/reconcile.js';
import type { ReconRecord, BaseReconSettings, PersistedStatus } from './reconcile/types.js';
import { deriveDiscovery } from './discover.js';

export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string };

export type IncidentRow = {
  projectId: string;
  eventId: string;
  checkName: string;
  severity: string;
  title: string;
  evidence: Record<string, unknown>;
};

export type Store = {
  insertEvent(job: EventJob): Promise<string>;
  findRecentByOrderId(
    projectId: string,
    orderId: string,
    excludeEventId: string,
  ): Promise<{ order_id: string; received_at: string } | null>;
  insertIncident(i: IncidentRow): Promise<void>;
  getProjectSettings(projectId: string): Promise<BaseReconSettings>;
  upsertReconciliationSide(input: {
    projectId: string; matchKey: string; side: 'backend' | 'browser';
    eventId: string; fields: Record<string, unknown>; occurredAt: string; eventName?: string;
  }): Promise<ReconRecord>;
  setReconciliationStatus(projectId: string, matchKey: string, status: PersistedStatus): Promise<void>;
  recordDiscovery(projectId: string, eventName: string, fields: string[]): Promise<void>;
};

export async function processEvent(
  job: EventJob,
  store: Store,
  plan: TrackingPlan,
): Promise<{ eventId: string; incidents: number }> {
  const eventId = await store.insertEvent(job);

  const d = deriveDiscovery(job.event, plan);
  if (d) await store.recordDiscovery(job.projectId, d.eventName, d.fields);

  const results = [];

  const missing = checkMissingRequiredField(job.event, plan.events[job.event.event_name]?.required);
  if (missing) results.push(missing);

  if (job.event.order_id) {
    const prior = await store.findRecentByOrderId(job.projectId, job.event.order_id, eventId);
    const dup = checkDuplicateEvent(job.receivedAt, job.event, prior);
    if (dup) results.push(dup);
  }

  for (const r of results) {
    if (!r) continue;
    await store.insertIncident({
      projectId: job.projectId,
      eventId,
      checkName: r.checkName,
      severity: r.severity,
      title: r.title,
      evidence: r.evidence,
    });
  }

  let reconIncidents = 0;
  const recon = await reconcileArrival(
    { projectId: job.projectId, event: job.event, receivedAt: job.receivedAt },
    eventId,
    store,
    plan,
    new Date().toISOString(),
  );
  if (recon && recon.checkName) {
    await store.insertIncident({
      projectId: job.projectId,
      eventId,
      checkName: recon.checkName,
      severity: recon.severity,
      title: recon.title,
      evidence: recon.evidence,
    });
    reconIncidents = 1;
  }

  return { eventId, incidents: results.length + reconIncidents };
}
