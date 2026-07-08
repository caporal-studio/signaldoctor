import type { WebhookSpec } from '@signaldoctor/tracking-plan';

export function getPath(obj: unknown, path: string): unknown {
  const segments = path.split('.');
  let cur: unknown = obj;
  for (const seg of segments) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export function mapWebhookToEvent(
  spec: WebhookSpec,
  payload: unknown,
  nowIso: string,
): Record<string, unknown> {
  const event: Record<string, unknown> = {
    event_name: spec.event_name,
    event_type: 'conversion',
    timestamp: nowIso,
    source: 'backend',
  };
  for (const [canonicalField, path] of Object.entries(spec.map)) {
    const value = getPath(payload, path);
    if (value !== undefined) event[canonicalField] = value;
  }
  return event;
}
