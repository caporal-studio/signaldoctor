import type { CanonicalEvent } from '@signaldoctor/schema';
import type { CheckResult } from './missing-required-field.js';

const DUPLICATE_WINDOW_MS = 1000;

export function checkDuplicateEvent(
  currentReceivedAt: string,
  event: CanonicalEvent,
  prior: { order_id: string; received_at: string; event_name?: string; source?: string; status?: string } | null,
): CheckResult {
  if (!event.order_id || !prior || prior.order_id !== event.order_id) return null;
  // Defence in depth: the store already filters by source and event name, but a different
  // source or event for the same order is never a duplicate (it is the reconciliation pair).
  const source = event.source === 'backend' ? 'backend' : 'browser';
  if (prior.source !== undefined && prior.source !== source) return null;
  if (prior.event_name !== undefined && prior.event_name !== event.event_name) return null;
  // A store webhook firing again because the order moved on (e.g. processing -> completed) is a
  // status transition of the same order, not a duplicate conversion.
  const status = (event as unknown as { status?: unknown }).status;
  if (prior.status !== undefined && typeof status === 'string' && status !== prior.status) return null;
  const deltaMs = new Date(currentReceivedAt).getTime() - new Date(prior.received_at).getTime();
  if (deltaMs < 0 || deltaMs > DUPLICATE_WINDOW_MS) return null;
  return {
    checkName: 'duplicate_event',
    severity: 'critical',
    title: `Evento duplicado: order_id ${event.order_id} em <${DUPLICATE_WINDOW_MS}ms`,
    evidence: { order_id: event.order_id, delta_ms: deltaMs },
  };
}
