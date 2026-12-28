import { describe, it, expect } from 'vitest';
import { classifyDestination } from './destinations.js';

describe('classifyDestination', () => {
  it('recognizes GA4 collect with its event type', () => {
    expect(classifyDestination('https://www.google-analytics.com/g/collect?v=2&en=purchase&tid=G-X')).toEqual({ id: 'ga4', eventType: 'purchase', txn: null });
  });
  it('recognizes the Meta pixel with its event type', () => {
    expect(classifyDestination('https://www.facebook.com/tr/?id=123&ev=Purchase')).toEqual({ id: 'meta', eventType: 'Purchase', txn: null });
  });
  it('recognizes TikTok with its event type', () => {
    expect(classifyDestination('https://analytics.tiktok.com/api/v2/pixel?event=CompletePayment')).toEqual({ id: 'tiktok', eventType: 'CompletePayment', txn: null });
  });
  it('recognizes Google Ads conversion with a null event type (untyped)', () => {
    expect(classifyDestination('https://www.googleadservices.com/pagead/conversion/123/?value=1')).toEqual({ id: 'google_ads', eventType: null, txn: null });
  });
  it('recognizes Pinterest with its event type', () => {
    expect(classifyDestination('https://ct.pinterest.com/v3/?event=checkout')).toEqual({ id: 'pinterest', eventType: 'checkout', txn: null });
  });
  it('returns null for a non-destination URL', () => {
    expect(classifyDestination('https://shop.com/cart')).toBeNull();
  });
  it('returns null for a malformed URL instead of throwing', () => {
    expect(classifyDestination('not a url')).toBeNull();
  });
});

describe('transaction id (kept in memory only)', () => {
  it('reads GA4 ep.transaction_id and Meta cd[order_id]', () => {
    expect(classifyDestination('https://www.google-analytics.com/g/collect?en=purchase&ep.transaction_id=A1')?.txn).toBe('A1');
    expect(classifyDestination('https://www.facebook.com/tr/?ev=Purchase&cd[order_id]=B2')?.txn).toBe('B2');
    expect(classifyDestination('https://analytics.tiktok.com/api/v2/pixel?event=CompletePayment')?.txn).toBeNull();
  });
});
