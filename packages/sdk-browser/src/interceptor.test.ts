import { describe, it, expect, vi, beforeEach } from 'vitest';
import { installInterceptor, recentHits, __resetInterceptorForTest } from './interceptor.js';

describe('installInterceptor', () => {
  beforeEach(() => {
    __resetInterceptorForTest();
    vi.unstubAllGlobals();
  });

  it('calls the original fetch with untouched args and returns its result', async () => {
    const original = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', original);
    installInterceptor();
    const res = await fetch('https://www.facebook.com/tr/?ev=Purchase', { method: 'POST' });
    expect(original).toHaveBeenCalledTimes(1);
    expect(original.mock.calls[0][0]).toBe('https://www.facebook.com/tr/?ev=Purchase');
    expect(original.mock.calls[0][1]).toEqual({ method: 'POST' });
    expect(res.status).toBe(200);
  });

  it('records a hit for a recognized destination', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
    installInterceptor();
    await fetch('https://www.google-analytics.com/g/collect?en=purchase');
    const hits = recentHits();
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe('ga4');
    expect(hits[0].eventType).toBe('purchase');
    expect(typeof hits[0].t).toBe('number');
  });

  it('records NO hit for a non-destination request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
    installInterceptor();
    await fetch('https://shop.com/api/cart');
    expect(recentHits()).toHaveLength(0);
  });

  it('propagates a rejected original fetch to the caller (does not turn it into a resolve)', async () => {
    const boom = new Error('network down');
    const original = vi.fn<typeof fetch>(async () => { throw boom; });
    vi.stubGlobal('fetch', original);
    installInterceptor();
    await expect(fetch('https://www.facebook.com/tr/?ev=Purchase')).rejects.toThrow('network down');
    expect(original).toHaveBeenCalledTimes(1);
  });

  it('never lets an observation error affect the original result', async () => {
    const original = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', original);
    installInterceptor();
    // Passing a URL object whose href getter throws simulates an observation failure.
    const evil = { toString() { throw new Error('boom'); } } as unknown as string;
    const res = await fetch(evil);
    expect(res.status).toBe(204);
    expect(original).toHaveBeenCalledTimes(1);
  });

  it('is idempotent — wrapping twice does not double-record', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
    installInterceptor();
    installInterceptor();
    await fetch('https://www.google-analytics.com/g/collect?en=view_item');
    expect(recentHits()).toHaveLength(1);
  });

  it('records a hit for sendBeacon and returns its boolean', () => {
    const beacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon: beacon } as unknown as Navigator);
    installInterceptor();
    const ok = navigator.sendBeacon('https://analytics.tiktok.com/api/v2/pixel?event=CompletePayment');
    expect(ok).toBe(true);
    expect(beacon).toHaveBeenCalledTimes(1);
    const hits = recentHits();
    expect(hits[0].id).toBe('tiktok');
    expect(hits[0].ok).toBe(true);
  });

  it('wraps XHR: calls original open/send with untouched args and records a hit', () => {
    const openSpy = vi.fn();
    const sendSpy = vi.fn();
    class FakeXHR {
      open(...args: unknown[]) { openSpy(...args); }
      send(...args: unknown[]) { sendSpy(...args); }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR as unknown as typeof XMLHttpRequest);
    installInterceptor();
    const xhr = new XMLHttpRequest();
    xhr.open('POST', 'https://www.google-analytics.com/g/collect?en=purchase');
    xhr.send('payload');
    expect(openSpy).toHaveBeenCalledWith('POST', 'https://www.google-analytics.com/g/collect?en=purchase');
    expect(sendSpy).toHaveBeenCalledWith('payload');
    const hits = recentHits();
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe('ga4');
  });

  it('bounds the ring buffer (never grows past the cap)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
    installInterceptor();
    for (let i = 0; i < 120; i++) {
      await fetch('https://www.google-analytics.com/g/collect?en=purchase');
    }
    // MAX_HITS is 100 in the implementation — the buffer must not grow unbounded.
    expect(recentHits().length).toBeLessThanOrEqual(100);
  });
});
