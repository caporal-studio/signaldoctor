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

const eventSpecSchema = z.object({
  required: z.array(z.string()).optional(),
  reconcile: reconcileSchema.optional(),
  monitor_fields: z.array(monitorFieldSchema).optional(),
  monitor_volume: monitorVolumeSchema.optional(),
  window_minutes: z.number().int().positive().default(15),
});

const webhookSpecSchema = z.object({
  secret_env: z.string().min(1),
  event_name: z.string().min(1),
  map: z.record(z.string(), z.string()).default({}),
});

const trackingPlanSchema = z.object({
  events: z.record(z.string(), eventSpecSchema).default({}),
  webhooks: z.record(z.string(), webhookSpecSchema).default({}),
});

export type CompareMode = 'exact' | 'numeric' | 'normalized';
export type CompareField = { field: string; mode: CompareMode; tolerance?: number };
export type ReconcileSpec = { match_key: string; web_originated: boolean; compare: CompareField[] };
export type MonitorField = { field: string; max_missing_rate: number };
export type MonitorVolume = { min_samples: number; drop_threshold: number };
export type EventSpec = { required?: string[]; reconcile?: ReconcileSpec; monitor_fields?: MonitorField[]; monitor_volume?: MonitorVolume; window_minutes: number };
export type WebhookSpec = { secret_env: string; event_name: string; map: Record<string, string> };
export type TrackingPlan = { events: Record<string, EventSpec>; webhooks: Record<string, WebhookSpec> };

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
