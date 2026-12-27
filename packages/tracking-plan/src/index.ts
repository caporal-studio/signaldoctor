import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const compareFieldSchema = z.object({
  field: z.string().min(1),
  mode: z.enum(['exact', 'numeric', 'normalized']),
  tolerance: z.number().optional(),
});

const reconcileSchema = z.object({
  match_key: z.string().min(1),
  web_originated: z.boolean().default(false),
  compare: z.array(compareFieldSchema).default([]),
});

const monitorFieldSchema = z.object({
  field: z.string().min(1),
  max_missing_rate: z.number().min(0).max(1).default(0.1),
});

const monitorVolumeSchema = z.object({
  min_samples: z.number().int().min(1).default(2),
  drop_threshold: z.number().min(0).max(1).default(0.4),
});

// Expected destinations (opt-in): the analytics tools this browser event should reach. Each closed
// hour with at least min_events browser events raises destination_missing when a destination was
// observed on fewer than (1 - max_missing_rate) of them. Some absence is normal (ad blockers,
// consent), so max_missing_rate should sit above the site's usual rate.
const expectedDestinationsSchema = z.object({
  destinations: z.array(z.enum(['ga4', 'meta', 'tiktok', 'google_ads', 'pinterest'])).min(1),
  max_missing_rate: z.number().min(0).max(1).default(0.3),
  min_events: z.number().int().positive().default(20),
});

const eventSpecSchema = z.object({
  required: z.array(z.string()).optional(),
  reconcile: reconcileSchema.optional(),
  monitor_fields: z.array(monitorFieldSchema).optional(),
  monitor_volume: monitorVolumeSchema.optional(),
  expected_destinations: expectedDestinationsSchema.optional(),
  window_minutes: z.number().int().positive().default(15),
});

// How a webhook proves it came from the store. Without `signature`, the shared secret must
// arrive in the x-signaldoctor-secret header (or ?secret= only with allow_query_secret: true,
// since URLs end up in logs). With `signature`, the platform's HMAC of the raw body is checked
// instead (WooCommerce: x-wc-webhook-signature, base64; Shopify: x-shopify-hmac-sha256, base64).
const signatureSchema = z.object({
  header: z.string().min(1).transform((h) => h.toLowerCase()),
  algorithm: z.literal('hmac-sha256').default('hmac-sha256'),
  encoding: z.enum(['base64', 'hex']).default('base64'),
});

// Only payloads whose field at `path` is one of `in` become events (e.g. paid order statuses);
// others are acknowledged with 200 and dropped, so the platform does not retry them.
const acceptWhenSchema = z.object({
  path: z.string().min(1),
  in: z.array(z.string()).min(1),
});

const webhookSpecSchema = z.object({
  secret_env: z.string().min(1),
  event_name: z.string().min(1),
  map: z.record(z.string(), z.string()).default({}),
  signature: signatureSchema.optional(),
  accept_when: acceptWhenSchema.optional(),
  allow_query_secret: z.boolean().default(false),
});

// What the worker keeps from a browser event's payload. `all` (default) keeps every field, as
// before. `declared` keeps only canonical fields plus the fields the plan names for that event
// (required, match_key, compare, monitor_fields), so personal data a page happens to send is
// never stored. Backend events are already reduced to the webhook map.
const privacySchema = z.object({
  browser_fields: z.enum(['all', 'declared']).default('all'),
});

const trackingPlanSchema = z.object({
  events: z.record(z.string(), eventSpecSchema).default({}),
  webhooks: z.record(z.string(), webhookSpecSchema).default({}),
  privacy: privacySchema.default({ browser_fields: 'all' }),
});

export type CompareMode = 'exact' | 'numeric' | 'normalized';
export type CompareField = { field: string; mode: CompareMode; tolerance?: number };
export type ReconcileSpec = { match_key: string; web_originated: boolean; compare: CompareField[] };
export type MonitorField = { field: string; max_missing_rate: number };
export type MonitorVolume = { min_samples: number; drop_threshold: number };
export type DestinationId = 'ga4' | 'meta' | 'tiktok' | 'google_ads' | 'pinterest';
export type ExpectedDestinations = { destinations: DestinationId[]; max_missing_rate: number; min_events: number };
export type EventSpec = { required?: string[]; reconcile?: ReconcileSpec; monitor_fields?: MonitorField[]; monitor_volume?: MonitorVolume; expected_destinations?: ExpectedDestinations; window_minutes: number };
export type WebhookSignature = { header: string; algorithm: 'hmac-sha256'; encoding: 'base64' | 'hex' };
export type WebhookAcceptWhen = { path: string; in: string[] };
export type WebhookSpec = {
  secret_env: string;
  event_name: string;
  map: Record<string, string>;
  signature?: WebhookSignature;
  accept_when?: WebhookAcceptWhen;
  allow_query_secret?: boolean;
};
export type PrivacySpec = { browser_fields: 'all' | 'declared' };
export type TrackingPlan = { events: Record<string, EventSpec>; webhooks: Record<string, WebhookSpec>; privacy?: PrivacySpec };

export const EMPTY_PLAN: TrackingPlan = { events: {}, webhooks: {} };

export function parseTrackingPlan(
  yamlText: string,
): { ok: true; plan: TrackingPlan } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = parseYaml(yamlText);
  } catch (e) {
    return { ok: false, error: `YAML parse error: ${(e as Error).message}` };
  }
  const result = trackingPlanSchema.safeParse(raw ?? {});
  if (!result.success) {
    const msg = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    return { ok: false, error: msg };
  }
  return { ok: true, plan: result.data as TrackingPlan };
}
export { validateEditablePlan, createLivePlans, MAX_EDITABLE_PLAN_BYTES, type LivePlans } from './live.js';
