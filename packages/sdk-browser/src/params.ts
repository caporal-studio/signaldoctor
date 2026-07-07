const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'gclid', 'fbclid', 'ttclid'] as const;

export function extractTrackingParams(url: string): Partial<Record<(typeof KEYS)[number], string>> {
  const params = new URL(url).searchParams;
  const out: Partial<Record<(typeof KEYS)[number], string>> = {};
  for (const key of KEYS) {
    const v = params.get(key);
    if (v) out[key] = v;
  }
  return out;
}
