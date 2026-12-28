import { classifyDestination } from './destinations.js';

// t is when the page FIRED the request (the call), not when the response came back: a GA4 call
// still in flight when the window closes did fire. ok is only known later and may stay unset.
export type Hit = { id: string; eventType: string | null; t: number; txn?: string | null; ok?: boolean };

const MAX_HITS = 100;
const buffer: Hit[] = [];
let wrapped = false;
// Time of the newest hit pushed out of the full buffer: an event whose window starts before it
// may have lost hits, so its result is partial (unknown), never "missing".
let droppedAt = -Infinity;

function record(rawUrl: string, ok?: boolean): Hit | null {
  const hit = classifyDestination(rawUrl);
  if (!hit) return null;
  const h: Hit = { id: hit.id, eventType: hit.eventType, t: Date.now(), txn: hit.txn, ok };
  buffer.push(h);
  if (buffer.length > MAX_HITS) droppedAt = buffer.shift()!.t;
  return h;
}

// Coerce the many request-target shapes (string | URL | Request) to a URL string, safely.
function urlOf(target: unknown): string {
  if (typeof target === 'string') return target;
  if (target instanceof URL) return target.href;
  if (target && typeof (target as { url?: unknown }).url === 'string') return (target as { url: string }).url;
  return String(target);
}

export function installInterceptor(): void {
  if (wrapped) return;
  wrapped = true;

  if (typeof fetch === 'function') {
    const original = fetch;
    globalThis.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      let hit: Hit | null = null;
      try { hit = record(urlOf(args[0])); } catch { /* observation must never affect the call */ }
      const p = original.apply(this, args);
      try {
        if (hit) {
          const h = hit;
          Promise.resolve(p).then(
            (res) => { h.ok = (res as Response)?.ok; },
            () => { h.ok = false; },
          );
        }
      } catch { /* ignore */ }
      return p;
    } as typeof fetch;
  }

  if (typeof navigator === 'object' && typeof navigator.sendBeacon === 'function') {
    const original = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url: string | URL, data?: BodyInit | null): boolean {
      const ok = original(url, data);
      try { record(urlOf(url), ok); } catch { /* ignore */ }
      return ok;
    };
  }

  if (typeof XMLHttpRequest === 'function') {
    const proto = XMLHttpRequest.prototype;
    const originalOpen = proto.open;
    const originalSend = proto.send;
    proto.open = function (this: XMLHttpRequest & { __sd_url?: string }, method: string, url: string | URL, ...rest: unknown[]) {
      try { this.__sd_url = urlOf(url); } catch { /* ignore */ }
      // @ts-expect-error variadic passthrough to the native signature
      return originalOpen.call(this, method, url, ...rest);
    };
    proto.send = function (this: XMLHttpRequest & { __sd_url?: string }, body?: Document | XMLHttpRequestBodyInit | null) {
      try { if (this.__sd_url) record(this.__sd_url); } catch { /* ignore */ }
      return originalSend.call(this, body as XMLHttpRequestBodyInit | null);
    };
  }
}

export function recentHits(): Hit[] {
  return buffer.slice();
}

export function lastDroppedHitAt(): number {
  return droppedAt;
}

// Test-only: reset module state between cases.
export function __resetInterceptorForTest(): void {
  buffer.length = 0;
  wrapped = false;
  droppedAt = -Infinity;
}
