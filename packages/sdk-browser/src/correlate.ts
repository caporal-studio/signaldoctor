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
