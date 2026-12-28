import type { Hit } from './interceptor.js';

// Canonical event type -> the set of destination-specific type strings that mean the same thing.
const TYPE_ALIASES: Record<string, string[]> = {
  purchase: ['purchase', 'Purchase', 'CompletePayment', 'checkout'],
  add_to_cart: ['add_to_cart', 'AddToCart'],
  view_item: ['view_item', 'ViewContent'],
  begin_checkout: ['begin_checkout', 'InitiateCheckout'],
};

// SignalDoctor's own canonical event names -> the destination type they correspond to.
// The documented plan uses purchase_completed; GA4 calls the same hit `purchase`.
const CANONICAL_NAMES: Record<string, string> = {
  purchase_completed: 'purchase',
};

// Canonical types treated as conversions — the only events an untyped destination may attach to.
const CONVERSION_TYPES = new Set(['purchase']);

function matchesType(hitType: string | null, rawEventType: string): boolean {
  const eventType = CANONICAL_NAMES[rawEventType] ?? rawEventType;
  if (hitType === null) return CONVERSION_TYPES.has(eventType); // untyped → conversions only
  const aliases = TYPE_ALIASES[eventType];
  if (aliases) return aliases.includes(hitType);
  return hitType === eventType; // fall back to an exact match for unknown/custom types
}

export function correlateDestinations(buffer: Hit[], eventType: string, now: number, windowMs: number): string[] {
  const ids = new Set<string>();
  for (const h of buffer) {
    if (h.t < now - windowMs || h.t > now + windowMs) continue; // symmetric slack
    if (matchesType(h.eventType, eventType)) ids.add(h.id);
  }
  return [...ids];
}

// A browser event waiting for its destination complement.
export type Tracked = { eventId: string; eventName: string; orderId?: string; t: number };

export type Resolution = { destinations: string[]; ambiguous: string[] };

// Which destinations a tracked event's matching hits reached, using hits fired from windowMs
// before to windowMs after track(). A hit that carries a transaction id counts only for the event
// with that same order id; for an event without an order id it is unknown, never a match. A hit
// without one counts only if exactly one tracked event of the same type could own it; otherwise
// that destination is ambiguous for this event: never attributed to every candidate, and never
// counted as missing. Ownership of an untagged hit is only settled once no later event could
// still claim it (the event tracked up to windowMs after the hit): until `now` passes that point
// the hit stays ambiguous, so the SDK decides at 2 x windowMs after track().
export function resolveDestinations(
  buffer: Hit[],
  event: Tracked,
  others: Tracked[],
  windowMs: number,
  now: number = Number.POSITIVE_INFINITY,
): Resolution {
  const seen = new Set<string>();
  const unsure = new Set<string>();
  for (const h of buffer) {
    if (h.t < event.t - windowMs || h.t > event.t + windowMs) continue;
    if (!matchesType(h.eventType, event.eventName)) continue;
    if (h.txn) {
      if (event.orderId !== undefined && h.txn === String(event.orderId)) seen.add(h.id);
      else if (event.orderId === undefined) unsure.add(h.id);
      continue;
    }
    if (h.t + windowMs > now) {
      unsure.add(h.id); // a later event could still own this hit
      continue;
    }
    const owners = others.filter(
      (o) =>
        o.eventId !== event.eventId &&
        matchesType(h.eventType, o.eventName) &&
        h.t >= o.t - windowMs &&
        h.t <= o.t + windowMs,
    );
    if (owners.length === 0) seen.add(h.id);
    else unsure.add(h.id);
  }
  return { destinations: [...seen], ambiguous: [...unsure].filter((d) => !seen.has(d)) };
}
