import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { checkMissingRequiredField } from './checks/missing-required-field.js';
import { checkDuplicateEvent } from './checks/duplicate-event.js';
import { reconcileArrival } from './reconcile/reconcile.js';
import type { ReconRecord, BaseReconSettings, PersistedStatus } from './reconcile/types.js';
import { deriveDiscovery } from './discover.js';
import { windowStart, isFieldMissing } from './fieldstats/bucket.js';
import { hourStart } from './volume/slice.js';
import { sanitizeDestinations } from './destinations.js';
import { storableEvent } from './privacy.js';
import { recordComplementBase, type ComplementStore } from './expected/complement.js';

export type EventJob = { projectId: string; event: CanonicalEvent; receivedAt: string; origin?: string };

export type IncidentRow = {
  projectId: string;
  eventId: string;
  checkName: string;
  severity: string;
  title: string;
  evidence: Record<string, unknown>;
};

export type PriorEvent = { order_id: string; received_at: string; event_name?: string; source?: string; status?: string };

export type Store = {
  insertEvent(job: EventJob): Promise<string>;
  // Latest earlier event for the same order *from the same source and event name*: a browser
  // event plus the backend confirmation of the same order is the pair reconciliation expects,
  // not a duplicate.
  findRecentByOrderId(
    projectId: string,
    orderId: string,
    excludeEventId: string,
    match: { eventName: string; source: 'browser' | 'backend' },
  ): Promise<PriorEvent | null>;
  insertIncident(i: IncidentRow): Promise<void>;
  getProjectSettings(projectId: string): Promise<BaseReconSettings>;
  upsertReconciliationSide(input: {
    projectId: string; matchKey: string; side: 'backend' | 'browser';
    eventId: string; fields: Record<string, unknown>; occurredAt: string; eventName?: string;
  }): Promise<ReconRecord>;
  setReconciliationStatus(projectId: string, matchKey: string, status: PersistedStatus): Promise<void>;
  resolveReconIncident(projectId: string, matchKey: string, checkName: string): Promise<void>;
  recordDiscovery(projectId: string, eventName: string, fields: string[]): Promise<void>;
  recordFieldStats(input: {
    projectId: string;
    eventName: string;
    field: string;
    windowStart: string;
    missing: boolean;
  }): Promise<void>;
  pruneFieldStats(projectId: string, olderThanDays: number): Promise<void>;
  recordHourlyEvent(input: { projectId: string; eventName: string; hourStart: string }): Promise<void>;
  pruneVolumeData(projectId: string, olderThanDays: number): Promise<void>;
  recordEventDestinations(input: { projectId: string; eventName: string; hourStart: string; destinations: string[] }): Promise<void>;
  pruneEventDestinations(projectId: string, olderThanDays: number): Promise<void>;
  // Counts a browser event of an event with expected_destinations into its hour. correlated: the
  // event has an event_id, so its destinations come from the complement (destination_events).
  recordDestinationWindow(input: { projectId: string; eventName: string; hourStart: string; correlated?: boolean }): Promise<void>;
} & ComplementStore;

export async function processEvent(
  job: EventJob,
  store: Store,
  plan: TrackingPlan,
): Promise<{ eventId: string; incidents: number }> {
  const eventId = await store.insertEvent({ ...job, event: storableEvent(job.event, plan) });

  const d = deriveDiscovery(job.event, plan);
  if (d) await store.recordDiscovery(job.projectId, d.eventName, d.fields);

  // Field-break stats: count total + missing per monitored field, per time window.
  const monSpec = plan.events[job.event.event_name];
  if (monSpec?.monitor_fields?.length) {
    const record = job.event as unknown as Record<string, unknown>;
    const ws = windowStart(job.receivedAt, monSpec.window_minutes);
    for (const m of monSpec.monitor_fields) {
      await store.recordFieldStats({
        projectId: job.projectId,
        eventName: job.event.event_name,
        field: m.field,
        windowStart: ws,
        missing: isFieldMissing(record, m.field),
      });
    }
  }

  // Volume baseline: count this event into its current 1h bucket (opt-in per event).
  if (monSpec?.monitor_volume) {
    await store.recordHourlyEvent({
      projectId: job.projectId,
      eventName: job.event.event_name,
      hourStart: hourStart(job.receivedAt),
    });
  }

  // A browser event with an event_id gets its destinations later, from the SDK's complement.
  // A replayed event_id (same id twice) is not counted again.
  const eventIdFromPage = job.event.source !== 'backend' ? job.event.event_id : undefined;
  let correlated = false;
  if (eventIdFromPage) {
    const r = await recordComplementBase(
      { projectId: job.projectId, eventId: eventIdFromPage, eventName: job.event.event_name, receivedAt: job.receivedAt, origin: job.origin },
      store,
    );
    correlated = r.recorded;
  }

  // Expected destinations: count every browser event of such an event, reached or not.
  if (monSpec?.expected_destinations && job.event.source !== 'backend' && (!eventIdFromPage || correlated)) {
    await store.recordDestinationWindow({
      projectId: job.projectId,
      eventName: job.event.event_name,
      hourStart: hourStart(job.receivedAt),
      correlated,
    });
  }

  // Destination visibility for events without an event_id (older SDKs): the destinations come in
  // the event itself. SDK-driven (not a plan opt-in) → guarded by a non-empty, sanitized destination[].
  const destinations = eventIdFromPage
    ? []
    : sanitizeDestinations((job.event as unknown as { destination?: unknown }).destination);
  if (destinations.length > 0) {
    await store.recordEventDestinations({
      projectId: job.projectId,
      eventName: job.event.event_name,
      hourStart: hourStart(job.receivedAt),
      destinations,
    });
  }

  const results = [];

  const missing = checkMissingRequiredField(job.event, plan.events[job.event.event_name]?.required);
  if (missing) results.push(missing);

  if (job.event.order_id) {
    const prior = await store.findRecentByOrderId(job.projectId, job.event.order_id, eventId, {
      eventName: job.event.event_name,
      source: job.event.source === 'backend' ? 'backend' : 'browser',
    });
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
