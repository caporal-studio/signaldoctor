// Sanitize the SDK-provided destination[] before it touches the aggregate table:
// only distinct, non-empty strings survive (mirrors the webhook isScalar guard).
export function sanitizeDestinations(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out = new Set<string>();
  for (const item of v) {
    if (typeof item === 'string' && item.length > 0) out.add(item);
  }
  return [...out];
}
