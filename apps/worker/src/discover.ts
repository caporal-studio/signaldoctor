import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

export function deriveDiscovery(
  event: CanonicalEvent,
  plan: TrackingPlan,
): { eventName: string; fields: string[] } | null {
  if (plan.events[event.event_name]) return null;
  const record = event as unknown as Record<string, unknown>;
  const fields = Object.keys(record).filter((k) => k !== 'event_name' && record[k] !== undefined && record[k] !== null);
  return { eventName: event.event_name, fields };
}
