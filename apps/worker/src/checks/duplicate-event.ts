import type { CanonicalEvent } from '@signaldoctor/schema';
import type { CheckResult } from './missing-required-field.js';

const DUPLICATE_WINDOW_MS = 1000;

export function checkDuplicateEvent(
  currentReceivedAt: string,
  event: CanonicalEvent,
  prior: { order_id: string; received_at: string } | null,
): CheckResult {
  if (!event.order_id || !prior || prior.order_id !== event.order_id) return null;
  const deltaMs = new Date(currentReceivedAt).getTime() - new Date(prior.received_at).getTime();
  if (deltaMs < 0 || deltaMs > DUPLICATE_WINDOW_MS) return null;
  return {
    checkName: 'duplicate_event',
    severity: 'critical',
    title: `Evento duplicado: order_id ${event.order_id} em <${DUPLICATE_WINDOW_MS}ms`,
    evidence: { order_id: event.order_id, delta_ms: deltaMs },
  };
}
