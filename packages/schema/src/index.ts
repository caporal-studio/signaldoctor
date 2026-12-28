import { z } from 'zod';

// A browser event's id is a random v4 UUID generated in the page (crypto.randomUUID). The
// destination complement refers to it, so a guessable id would let anyone holding the public
// token attach destinations to another visitor's event.
export const EVENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function isEventId(v: unknown): v is string {
  return typeof v === 'string' && EVENT_ID_RE.test(v);
}

export const DESTINATION_IDS = ['ga4', 'meta', 'tiktok', 'google_ads', 'pinterest'] as const;
export type DestinationId = (typeof DESTINATION_IDS)[number];

export const canonicalEventSchema = z
  .object({
    event_name: z.string().min(1),
    event_type: z.string().min(1),
    timestamp: z.string().datetime(),
    session_id: z.string().optional(),
    anonymous_id: z.string().optional(),
    order_id: z.string().optional(),
    value: z.number().min(0).optional(),
    currency: z.string().optional(),
    page_url: z.string().url().optional(),
    referrer: z.string().optional(),
    utm_source: z.string().optional(),
    utm_medium: z.string().optional(),
    utm_campaign: z.string().optional(),
    gclid: z.string().nullable().optional(),
    fbclid: z.string().nullable().optional(),
    ttclid: z.string().nullable().optional(),
    event_id: z.string().regex(EVENT_ID_RE).optional(),
    destination: z.array(z.string()).optional(),
    source: z.enum(['browser', 'backend']).default('browser'),
  })
  .passthrough();

export type CanonicalEvent = z.infer<typeof canonicalEventSchema>;

export const REQUIRED_FIELDS_BY_EVENT: Record<string, string[]> = {
  purchase_completed: ['order_id', 'value', 'currency'],
};

export function validateEvent(
  input: unknown,
): { success: true; data: CanonicalEvent } | { success: false; errors: string[] } {
  const result = canonicalEventSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  const errors = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  return { success: false, errors };
}

// Sent by the SDK once per browser event, after a short observation window: the analytics
// destinations the browser sent a matching request to, the ones it could not attribute to this
// event (two events in the same window and no transaction id), and whether the page closed before
// the window ended. It only adds information; it never creates or counts an event.
export const destinationComplementSchema = z
  .object({
    event_id: z.string().regex(EVENT_ID_RE),
    destinations: z.array(z.enum(DESTINATION_IDS)).max(DESTINATION_IDS.length).default([]),
    ambiguous: z.array(z.enum(DESTINATION_IDS)).max(DESTINATION_IDS.length).default([]),
    partial: z.boolean().default(false),
  })
  .strict();

export type DestinationComplement = z.infer<typeof destinationComplementSchema>;

export function validateComplement(
  input: unknown,
): { success: true; data: DestinationComplement } | { success: false; errors: string[] } {
  const result = destinationComplementSchema.safeParse(input);
  if (result.success) {
    const destinations = [...new Set(result.data.destinations)];
    const ambiguous = [...new Set(result.data.ambiguous)].filter((d) => !destinations.includes(d));
    return { success: true, data: { ...result.data, destinations, ambiguous } };
  }
  return { success: false, errors: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
}
