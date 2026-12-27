import { describe, it, expect, vi, beforeEach } from 'vitest';

const init = vi.fn((...a: unknown[]) => { void a; });
const track = vi.fn(async (...a: unknown[]) => { void a; });
vi.mock('./index.js', () => ({ SignalDoctor: { init: (...a: unknown[]) => init(...a), track: (...a: unknown[]) => track(...a) } }));
const { boot } = await import('./loader.js');
type Win = { signaldoctor?: ((...a: unknown[]) => void) & { q?: unknown[][] } };

beforeEach(() => { init.mockClear(); track.mockClear(); });

describe('loader', () => {
  it('replays queued calls with init first, then calls the SDK directly', () => {
    const q = [['track', 'purchase_completed', { order_id: '1' }], ['init', { token: 't', endpoint: 'e' }]];
    const win: Win = { signaldoctor: Object.assign(() => {}, { q }) };
    boot(win);
    expect(init).toHaveBeenCalledWith({ token: 't', endpoint: 'e' });
    expect(track).toHaveBeenCalledWith('purchase_completed', { order_id: '1' });
    expect(init.mock.invocationCallOrder[0]).toBeLessThan(track.mock.invocationCallOrder[0]);
    win.signaldoctor!('track', 'add_to_cart', {});
    expect(track).toHaveBeenCalledTimes(2);
  });
  it('never throws into the page when the SDK throws', () => {
    init.mockImplementationOnce(() => { throw new Error('boom'); });
    const win: Win = { signaldoctor: Object.assign(() => {}, { q: [['init', {}]] }) };
    expect(() => boot(win)).not.toThrow();
  });
  it('works without a queue and is idempotent', () => {
    const win: Win = {};
    boot(win);
    const first = win.signaldoctor;
    boot(win);
    expect(win.signaldoctor).toBe(first);
  });
});
