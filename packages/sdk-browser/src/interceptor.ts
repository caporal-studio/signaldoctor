import { classifyDestination } from './destinations.js';

export type Hit = { id: string; eventType: string | null; t: number; ok?: boolean };

const MAX_HITS = 50;
const buffer: Hit[] = [];
let wrapped = false;

function record(rawUrl: string, ok?: boolean): void {
  const hit = classifyDestination(rawUrl);
  if (!hit) return;
  buffer.push({ id: hit.id, eventType: hit.eventType, t: Date.now(), ok });
  if (buffer.length > MAX_HITS) buffer.shift();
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
      const p = original.apply(this, args);
      try {
        const url = urlOf(args[0]);
        Promise.resolve(p).then(
          (res) => { try { record(url, (res as Response)?.ok); } catch { /* ignore */ } },
          () => { try { record(url, false); } catch { /* ignore */ } },
        );
      } catch { /* observation must never affect the call */ }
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

// Test-only: reset module state between cases.
export function __resetInterceptorForTest(): void {
  buffer.length = 0;
  wrapped = false;
}
