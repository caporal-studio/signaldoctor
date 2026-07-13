import { describe, it, expect } from 'vitest';
import { classifyDestination } from './destinations.js';

describe('classifyDestination', () => {
  it('recognizes GA4 collect with its event type', () => {
    expect(classifyDestination('https://www.google-analytics.com/g/collect?v=2&en=purchase&tid=G-X')).toEqual({ id: 'ga4', eventType: 'purchase' });
  });
  it('recognizes the Meta pixel with its event type', () => {
    expect(classifyDestination('https://www.facebook.com/tr/?id=123&ev=Purchase')).toEqual({ id: 'meta', eventType: 'Purchase' });
  });
  it('recognizes TikTok with its event type', () => {
    expect(classifyDestination('https://analytics.tiktok.com/api/v2/pixel?event=CompletePayment')).toEqual({ id: 'tiktok', eventType: 'CompletePayment' });
  });
  it('recognizes Google Ads conversion with a null event type (untyped)', () => {
    expect(classifyDestination('https://www.googleadservices.com/pagead/conversion/123/?value=1')).toEqual({ id: 'google_ads', eventType: null });
  });
  it('recognizes Pinterest with its event type', () => {
    expect(classifyDestination('https://ct.pinterest.com/v3/?event=checkout')).toEqual({ id: 'pinterest', eventType: 'checkout' });
  });
  it('returns null for a non-destination URL', () => {
    expect(classifyDestination('https://shop.com/cart')).toBeNull();
  });
  it('returns null for a malformed URL instead of throwing', () => {
    expect(classifyDestination('not a url')).toBeNull();
  });
});
