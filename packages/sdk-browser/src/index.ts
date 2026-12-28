import { extractTrackingParams } from './params.js';
import { installInterceptor, lastDroppedHitAt, recentHits } from './interceptor.js';
import { resolveDestinations, type Tracked } from './correlate.js';

type Config = { projectId: string; token: string; endpoint: string; mode?: 'observe'; destinationWindowMs?: number };

let config: Config | null = null;

// The observation window around track(): hits fired up to this long before or after it are
// matched to the event. The event itself is sent at once; only the complement waits.
const DEFAULT_WINDOW_MS = 2000;

const pending = new Map<string, { tracked: Tracked; timer: ReturnType<typeof setTimeout> }>();
// Recently completed events stay here for one more window: a later event can only claim an
// untagged hit if no recent event could own it too.
let recent: Tracked[] = [];

function windowMs(): number {
  return config?.destinationWindowMs ?? DEFAULT_WINDOW_MS;
}

function randomEventId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  c!.getRandomValues(b); // no crypto at all: fails here and track() rejects, never a weak id
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Browser requests are "simple" for CORS (text/plain, no Authorization header), so they need no
// preflight and still leave the page on pagehide. The public token travels in the body, never in
// the URL; the collector accepts only a public browser token there.
function send(url: string, payload: Record<string, unknown>, useBeacon = false): Promise<unknown> | void {
  const body = JSON.stringify({ token: config!.token, ...payload });
  if (useBeacon && typeof navigator === 'object' && typeof navigator.sendBeacon === 'function') {
    try {
      if (navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return;
    } catch { /* fall back to fetch */ }
  }
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body, keepalive: true });
}

function complementUrl(): string {
  return `${config!.endpoint.replace(/\/+$/, '')}/complement`;
}

function finish(eventId: string, partial: boolean): void {
  const entry = pending.get(eventId);
  if (!entry || !config) return;
  pending.delete(eventId);
  clearTimeout(entry.timer);
  const now = Date.now();
  const w = windowMs();
  const others = [...recent, ...[...pending.values()].map((p) => p.tracked)];
  const r = resolveDestinations(recentHits(), entry.tracked, others, w, now);
  // A competing event for one of this event's hits lies within 2w of it, and the next decision
  // can be up to 2w later: keep 4w of history.
  recent = [...recent.filter((t) => t.t >= now - 4 * w), entry.tracked];
  // Hits pushed out of a full buffer may have belonged to this event: say so.
  const lost = lastDroppedHitAt() >= entry.tracked.t - w;
  try {
    const p = send(complementUrl(), { event_id: eventId, destinations: r.destinations, ambiguous: r.ambiguous, partial: partial || lost }, partial);
    if (p) void Promise.resolve(p).catch(() => {});
  } catch { /* the complement is best effort; a missing one is "unknown", not "missing" */ }
}

function onPageHide(): void {
  for (const id of [...pending.keys()]) finish(id, true);
}

export const SignalDoctor = {
  init(cfg: Config): void {
    config = { mode: 'observe', ...cfg };
    try {
      installInterceptor();
    } catch {
      /* interceptor must never break init */
    }
    try {
      if (typeof addEventListener === 'function') addEventListener('pagehide', onPageHide);
    } catch { /* ignore */ }
  },

  async track(eventName: string, props: Record<string, unknown> = {}): Promise<void> {
    if (!config) throw new Error('SignalDoctor.init must be called before track');
    const params = extractTrackingParams(location.href);
    const eventType = (props.event_type as string) ?? 'custom';
    const eventId = randomEventId();
    const t = Date.now();
    const orderId = props.order_id === undefined || props.order_id === null ? undefined : String(props.order_id);
    // Destinations are matched by event_name (GA4 en=purchase, Meta ev=Purchase), not event_type.
    const tracked: Tracked = { eventId, eventName, orderId, t };
    // Decide at 2 x window: by then no later event can still claim one of this event's hits.
    pending.set(eventId, { tracked, timer: setTimeout(() => finish(eventId, false), 2 * windowMs()) });
    const event = {
      event_name: eventName,
      event_type: eventType,
      timestamp: new Date(t).toISOString(),
      ...params,
      ...props,
      event_id: eventId,
    };
    await send(config.endpoint, event);
  },
};

// Test-only: forget pending events between cases.
export function __resetSdkForTest(): void {
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
  recent = [];
}
