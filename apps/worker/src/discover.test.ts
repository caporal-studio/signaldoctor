import { describe, it, expect } from 'vitest';
import { deriveDiscovery } from './discover.js';
import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const plan: TrackingPlan = { events: { purchase_completed: { required: ['order_id'], window_minutes: 15 } }, webhooks: {} };

const declared: CanonicalEvent = { event_name: 'purchase_completed', event_type: 'conversion', timestamp: '2026-07-08T10:00:00Z', order_id: 'o1', source: 'browser' };
const undeclared: CanonicalEvent = { event_name: 'newsletter_signup', event_type: 'lead', timestamp: '2026-07-08T10:00:00Z', source: 'browser', email: 'a@x.com' } as CanonicalEvent;

describe('deriveDiscovery', () => {
  it('returns null for a declared event', () => {
    expect(deriveDiscovery(declared, plan)).toBeNull();
  });
  it('returns name + observed fields for an undeclared event', () => {
    const d = deriveDiscovery(undeclared, plan);
    expect(d?.eventName).toBe('newsletter_signup');
    expect(d?.fields).toEqual(expect.arrayContaining(['email', 'event_type', 'timestamp']));
  });
  it('excludes event_name and drops undefined/null-valued fields', () => {
    const messy = {
      event_name: 'newsletter_signup', event_type: 'lead', timestamp: '2026-07-08T10:00:00Z',
      source: 'browser', email: 'a@x.com', utm_source: undefined, gclid: null,
    } as unknown as CanonicalEvent;
    const d = deriveDiscovery(messy, plan);
    expect(d?.fields).not.toContain('event_name'); // the name is not itself an observed field
    expect(d?.fields).not.toContain('utm_source'); // undefined value → dropped
    expect(d?.fields).not.toContain('gclid');       // null value → dropped
    expect(d?.fields).toEqual(expect.arrayContaining(['email', 'event_type', 'timestamp', 'source']));
  });
});
