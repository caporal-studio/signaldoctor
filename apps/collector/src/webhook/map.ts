import type { WebhookSpec } from '@signaldoctor/tracking-plan';

// A mapped value is usable only if it's a scalar (string/number/boolean).
// Objects, arrays, null and undefined are not valid canonical field values.
function isScalar(v: unknown): v is string | number | boolean {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

// Store platforms send canonical fields in their own types (WooCommerce: numeric `id`,
// decimal-string `total`). The canonical schema needs order_id/currency as strings and value as
// a number, so these fields are converted explicitly; anything ambiguous is left as it came
// and fails schema validation loudly instead of being guessed.
const STRING_FIELDS = new Set(['order_id', 'currency']);
const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

function coerce(field: string, value: string | number | boolean): string | number | boolean {
  if (STRING_FIELDS.has(field) && typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (field === 'value' && typeof value === 'string' && DECIMAL_RE.test(value.trim())) return Number(value.trim());
  return value;
}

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
    // Only map scalar values. A path resolving to an object/array (a mis-mapped path,
    // e.g. pointing `email` at the whole `billing` object) is skipped, so the field
    // fails loudly (absent) rather than storing a non-scalar the schema would accept
    // via passthrough. Note: 0 and false are valid scalars and are kept.
    if (isScalar(value)) event[canonicalField] = coerce(canonicalField, value);
  }
  return event;
}
