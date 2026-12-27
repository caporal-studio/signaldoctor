import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

// Fields of the canonical contract (packages/schema); always kept.
const CANONICAL_FIELDS = [
  'event_name', 'event_type', 'timestamp', 'session_id', 'anonymous_id', 'order_id', 'value', 'currency',
  'page_url', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'gclid', 'fbclid', 'ttclid',
  'destination', 'source',
];

// The payload that is written to the events table. With privacy.browser_fields = 'declared', a
// browser event keeps only canonical fields and the fields the plan declares for that event.
export function storableEvent(event: CanonicalEvent, plan: TrackingPlan): CanonicalEvent {
  if (plan.privacy?.browser_fields !== 'declared' || event.source === 'backend') return event;
  const spec = plan.events[event.event_name];
  const allowed = new Set<string>(CANONICAL_FIELDS);
  for (const f of spec?.required ?? []) allowed.add(f);
  if (spec?.reconcile) {
    allowed.add(spec.reconcile.match_key);
    for (const c of spec.reconcile.compare) allowed.add(c.field);
  }
  for (const m of spec?.monitor_fields ?? []) allowed.add(m.field);
  const record = event as unknown as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) if (allowed.has(k)) kept[k] = v;
  return kept as unknown as CanonicalEvent;
}
