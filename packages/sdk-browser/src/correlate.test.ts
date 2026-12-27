import { describe, it, expect } from 'vitest';
import { correlateDestinations } from './correlate.js';
import type { Hit } from './interceptor.js';

const now = 1_000_000;
const w = 2000;

describe('correlateDestinations', () => {
  it('matches destinations that fired the same event type within the window', () => {
    const buf: Hit[] = [
      { id: 'ga4', eventType: 'purchase', t: now - 100 },
      { id: 'meta', eventType: 'Purchase', t: now - 50 },
    ];
    expect(correlateDestinations(buf, 'purchase', now, w).sort()).toEqual(['ga4', 'meta']);
  });
  it('excludes hits outside the window', () => {
    const buf: Hit[] = [{ id: 'ga4', eventType: 'purchase', t: now - 9999 }];
    expect(correlateDestinations(buf, 'purchase', now, w)).toEqual([]);
  });
  it('excludes a different event type (a PageView must not count as a purchase)', () => {
    const buf: Hit[] = [{ id: 'meta', eventType: 'PageView', t: now - 10 }];
    expect(correlateDestinations(buf, 'purchase', now, w)).toEqual([]);
  });
  it('dedups the same destination firing twice', () => {
    const buf: Hit[] = [
      { id: 'ga4', eventType: 'purchase', t: now - 30 },
      { id: 'ga4', eventType: 'purchase', t: now - 10 },
    ];
    expect(correlateDestinations(buf, 'purchase', now, w)).toEqual(['ga4']);
  });
  it('attaches an untyped destination ONLY to a conversion event', () => {
    const buf: Hit[] = [{ id: 'google_ads', eventType: null, t: now - 10 }];
    expect(correlateDestinations(buf, 'purchase', now, w)).toEqual(['google_ads']);
    expect(correlateDestinations(buf, 'add_to_cart', now, w)).toEqual([]);
  });
  it('includes hits exactly on the window boundary and excludes just beyond it', () => {
    const buf: Hit[] = [
      { id: 'ga4', eventType: 'purchase', t: now - w },      // exactly at the lower edge → included
      { id: 'meta', eventType: 'purchase', t: now + w },     // exactly at the upper edge → included
      { id: 'tiktok', eventType: 'CompletePayment', t: now - w - 1 }, // just beyond → excluded
    ];
    expect(correlateDestinations(buf, 'purchase', now, w).sort()).toEqual(['ga4', 'meta']);
  });
  it('returns an empty array when the buffer is empty', () => {
    expect(correlateDestinations([], 'purchase', now, w)).toEqual([]);
  });
});

describe('canonical SignalDoctor names', () => {
  const now = 1_000_000;
  const w = 3000;
  it('matches the GA4 purchase hit for purchase_completed (regression)', () => {
    const buf: Hit[] = [
      { id: 'ga4', eventType: 'purchase', t: now - 100 },
      { id: 'meta', eventType: 'Purchase', t: now - 50 },
    ];
    expect(correlateDestinations(buf, 'purchase_completed', now, w).sort()).toEqual(['ga4', 'meta']);
  });
  it('treats purchase_completed as a conversion for untyped destinations', () => {
    const buf: Hit[] = [{ id: 'google_ads', eventType: null, t: now - 10 }];
    expect(correlateDestinations(buf, 'purchase_completed', now, w)).toEqual(['google_ads']);
  });
  it('still keeps unrelated hits out', () => {
    const buf: Hit[] = [{ id: 'ga4', eventType: 'page_view', t: now - 10 }];
    expect(correlateDestinations(buf, 'purchase_completed', now, w)).toEqual([]);
  });
});
