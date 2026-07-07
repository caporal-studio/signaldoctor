import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignalDoctor } from './index.js';

describe('SignalDoctor.track', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 202 })));
    vi.stubGlobal('location', { href: 'https://shop.com/?utm_source=google&gclid=abc' } as Location);
  });

  it('posts an event enriched with captured params', async () => {
    SignalDoctor.init({ projectId: 'p1', token: 'tok', endpoint: 'https://c.dev/events' });
    await SignalDoctor.track('purchase_completed', {
      event_type: 'conversion',
      order_id: 'o1',
      value: 10,
      currency: 'BRL',
    });

    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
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
