import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignalDoctor } from './index.js';
import { installInterceptor, __resetInterceptorForTest } from './interceptor.js';

// SignalDoctor.init now installs the interceptor (wraps fetch). Reset that module state before
// every test so a wrapped fetch from one test never leaks into the next test's fresh fetch stub.
beforeEach(() => {
  __resetInterceptorForTest();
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
    expect(opts.headers.Authorization).toBe('Bearer tok');
    const body = JSON.parse(opts.body);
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

describe('SignalDoctor.track destination correlation', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 202 })));
    vi.stubGlobal('location', { href: 'https://shop.com/' } as Location);
  });

  it('attaches the destinations observed in the window', async () => {
    // Capture the spy before installInterceptor() wraps global fetch.
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    // The interceptor records the GA4/Meta purchase pings; track() then correlates them.
    installInterceptor();
    await fetch('https://www.google-analytics.com/g/collect?en=purchase');
    await fetch('https://www.facebook.com/tr/?ev=Purchase');
    // The interceptor records hits in a .then() off the original promise; flush microtasks.
    await Promise.resolve();
    SignalDoctor.init({ projectId: 'p', token: 't', endpoint: 'https://c/events' });
    // Real convention: event_name is 'purchase', event_type is the canonical category 'conversion'.
    // Correlation must key on the event_name (which matches the GA4 en=/Meta ev= pings), not the type.
    await SignalDoctor.track('purchase', { event_type: 'conversion' });
    const postCall = fetchMock.mock.calls.find((c) => c[0] === 'https://c/events')!;
    const body = JSON.parse(postCall[1].body);
    expect((body.destination as string[]).sort()).toEqual(['ga4', 'meta']);
  });

  it('omits destination when nothing was observed in the window', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    SignalDoctor.init({ projectId: 'p', token: 't', endpoint: 'https://c/events' });
    await SignalDoctor.track('purchase', { event_type: 'conversion' });
    const postCall = fetchMock.mock.calls.find((c) => c[0] === 'https://c/events')!;
    const body = JSON.parse(postCall[1].body);
    expect(body.destination).toBeUndefined();
  });
});
