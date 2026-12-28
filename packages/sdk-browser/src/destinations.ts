export type DestinationSig = {
  id: string;
  test: (u: URL) => boolean;
  eventType: (u: URL) => string | null;
  // The order/transaction id the hit carries, when the platform puts one in the URL. Used only in
  // memory to pair a hit with the right order; it never leaves the browser.
  txn?: (u: URL) => string | null;
};

const hostEndsWith = (u: URL, suffix: string): boolean => u.hostname === suffix || u.hostname.endsWith('.' + suffix);

// Order matters only for readability; ids are mutually exclusive by host+path.
const SIGNATURES: DestinationSig[] = [
  { id: 'ga4', test: (u) => (hostEndsWith(u, 'google-analytics.com') || hostEndsWith(u, 'analytics.google.com')) && u.pathname.includes('/g/collect'), eventType: (u) => u.searchParams.get('en'), txn: (u) => u.searchParams.get('ep.transaction_id') },
  { id: 'meta', test: (u) => hostEndsWith(u, 'facebook.com') && u.pathname.startsWith('/tr'), eventType: (u) => u.searchParams.get('ev'), txn: (u) => u.searchParams.get('cd[order_id]') },
  { id: 'tiktok', test: (u) => hostEndsWith(u, 'analytics.tiktok.com'), eventType: (u) => u.searchParams.get('event') },
  { id: 'google_ads', test: (u) => hostEndsWith(u, 'googleadservices.com') && u.pathname.startsWith('/pagead/'), eventType: () => null },
  { id: 'pinterest', test: (u) => hostEndsWith(u, 'pinterest.com') && u.pathname.startsWith('/v3/'), eventType: (u) => u.searchParams.get('event') },
];

export function classifyDestination(rawUrl: string): { id: string; eventType: string | null; txn: string | null } | null {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  for (const s of SIGNATURES) {
    if (s.test(u)) return { id: s.id, eventType: s.eventType(u), txn: s.txn?.(u) || null };
  }
  return null;
}
