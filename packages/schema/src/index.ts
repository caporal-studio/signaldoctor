import { z } from 'zod';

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
