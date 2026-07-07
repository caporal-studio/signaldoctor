import type { CanonicalEvent } from '@signaldoctor/schema';
import { checkMissingRequiredField } from './checks/missing-required-field.js';
import { checkDuplicateEvent } from './checks/duplicate-event.js';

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
};

export async function processEvent(
  job: EventJob,
  store: Store,
): Promise<{ eventId: string; incidents: number }> {
  const eventId = await store.insertEvent(job);
  const results = [];

  const missing = checkMissingRequiredField(job.event);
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

  return { eventId, incidents: results.length };
}
