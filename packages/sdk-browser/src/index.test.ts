import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SignalDoctor, __resetSdkForTest } from './index.js';
import { __resetInterceptorForTest } from './interceptor.js';

// SignalDoctor.init now installs the interceptor (wraps fetch). Reset that module state before
// every test so a wrapped fetch from one test never leaks into the next test's fresh fetch stub.
beforeEach(() => {
  __resetInterceptorForTest();
  __resetSdkForTest();
});

describe('SignalDoctor.track', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 202 })));
    vi.stubGlobal('location', { href: 'https://shop.com/?utm_source=google&gclid=abc' } as Location);
  });

  it('posts an event enriched with captured params', async () => {
    // Capture the spy before init(), which wraps global fetch via the interceptor.
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    SignalDoctor.init({ projectId: 'p1', token: 'tok', endpoint: 'https://c.dev/events' });
    await SignalDoctor.track('purchase_completed', {
      event_type: 'conversion',
      order_id: 'o1',
      value: 10,
      currency: 'BRL',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('https://c.dev/events');
    // A simple CORS request: text/plain, no Authorization header, the public token in the body.
    expect(opts.headers.Authorization).toBeUndefined();
    expect(opts.headers['Content-Type']).toBe('text/plain');
    expect(opts.keepalive).toBe(true);
    const body = JSON.parse(opts.body);
    expect(body.token).toBe('tok');
    expect(body.event_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(body.event_name).toBe('purchase_completed');
    expect(body.utm_source).toBe('google');
    expect(body.gclid).toBe('abc');
  });

  it('throws if track is called before init', async () => {
    // Re-import a fresh module to reset internal config.
    vi.resetModules();
    const { SignalDoctor: Fresh } = await import('./index.js');
    await expect(Fresh.track('x')).rejects.toThrow(/init/);
  });
});


const GA4 = (en: string, txn?: string) => `https://www.google-analytics.com/g/collect?en=${en}${txn ? `&ep.transaction_id=${txn}` : ''}`;
const META = (ev: string, txn?: string) => `https://www.facebook.com/tr/?ev=${ev}${txn ? `&cd[order_id]=${txn}` : ''}`;

describe('destination complement after a short window', () => {
  let calls: { url: string; body: Record<string, unknown>; via: 'fetch' | 'beacon' }[];
  let pageHide: (() => void) | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    calls = [];
    pageHide = undefined;
    vi.stubGlobal('fetch', vi.fn((url: string, opts?: RequestInit) => {
      if (url.startsWith('https://c/')) calls.push({ url, body: JSON.parse(String(opts!.body)), via: 'fetch' });
      return new Promise<Response>(() => {}); // never resolves: a request still in flight
    }));
    vi.stubGlobal('location', { href: 'https://shop.com/' } as Location);
    vi.stubGlobal('addEventListener', (type: string, fn: () => void) => { if (type === 'pagehide') pageHide = fn; });
    vi.stubGlobal('navigator', { sendBeacon: vi.fn((url: string, data: Blob) => {
      void data.text().then((t) => calls.push({ url, body: JSON.parse(t), via: 'beacon' }));
      return true;
    }) });
    SignalDoctor.init({ projectId: 'p', token: 't', endpoint: 'https://c/events' });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const complements = () => calls.filter((c) => c.url === 'https://c/events/complement');
  const base = () => calls.filter((c) => c.url === 'https://c/events');

  it('sends the event at once and the complement once, after the window', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    expect(base()).toHaveLength(1);
    expect(complements()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(complements()).toHaveLength(1);
    expect(complements()[0].body).toMatchObject({ token: 't', event_id: base()[0].body.event_id, destinations: [], ambiguous: [], partial: false });
  });

  it('gives the same result whether the GA4 tag fires before or after track()', async () => {
    void fetch(GA4('purchase'));
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    await vi.advanceTimersByTimeAsync(2100);
    void SignalDoctor.track('purchase_completed', { order_id: 'B2' });
    await vi.advanceTimersByTimeAsync(300);
    void fetch(GA4('purchase')); // fires 300 ms AFTER track(), the case the old SDK missed
    await vi.advanceTimersByTimeAsync(5000);
    const [a, b] = complements();
    expect(a.body.destinations).toEqual(['ga4']);
    expect(b.body.destinations).toEqual(['ga4']);
  });

  it('counts a hit whose fetch never resolves, by the time it was fired', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    await vi.advanceTimersByTimeAsync(1500);
    void fetch(META('Purchase'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(complements()[0].body.destinations).toEqual(['meta']);
  });

  it('pairs hits with their own order when the hit carries a transaction id', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    await vi.advanceTimersByTimeAsync(100);
    void SignalDoctor.track('purchase_completed', { order_id: 'B2' });
    void fetch(GA4('purchase', 'B2'));
    void fetch(META('Purchase', 'A1'));
    await vi.advanceTimersByTimeAsync(3000);
    const byOrder = Object.fromEntries(complements().map((c) => [
      base().find((b) => b.body.event_id === c.body.event_id)!.body.order_id, c.body]));
    expect(byOrder.A1).toMatchObject({ destinations: ['meta'], ambiguous: [] });
    expect(byOrder.B2).toMatchObject({ destinations: ['ga4'], ambiguous: [] });
  });

  it('marks an untagged hit ambiguous when two orders overlap, and gives it to neither', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    await vi.advanceTimersByTimeAsync(100);
    void SignalDoctor.track('purchase_completed', { order_id: 'B2' });
    void fetch(GA4('purchase'));
    await vi.advanceTimersByTimeAsync(3000);
    for (const c of complements()) expect(c.body).toMatchObject({ destinations: [], ambiguous: ['ga4'] });
  });

  it('does not count a hit of another type (a PageView is not a purchase)', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    void fetch(META('PageView'));
    await vi.advanceTimersByTimeAsync(2500);
    expect(complements()[0].body).toMatchObject({ destinations: [], ambiguous: [] });
  });

  it('on pagehide sends what it has by beacon, marked partial, exactly once', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    void fetch(GA4('purchase'));
    await vi.advanceTimersByTimeAsync(500);
    pageHide!();
    await vi.advanceTimersByTimeAsync(5000);
    const c = complements();
    expect(c).toHaveLength(1);
    expect(c[0].via).toBe('beacon');
    expect(c[0].body).toMatchObject({ destinations: ['ga4'], partial: true });
  });

  it('never sends the URL or parameters of a destination hit', async () => {
    void SignalDoctor.track('purchase_completed', { order_id: 'A1' });
    void fetch(GA4('purchase', 'A1') + '&uid=secret');
    await vi.advanceTimersByTimeAsync(2500);
    expect(JSON.stringify(calls)).not.toContain('secret');
    expect(JSON.stringify(complements())).not.toContain('google-analytics');
  });
});
