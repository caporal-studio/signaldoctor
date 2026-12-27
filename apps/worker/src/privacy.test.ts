import { describe, it, expect } from 'vitest';
import { storableEvent } from './privacy.js';
import type { CanonicalEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

const plan = (browser_fields: 'all' | 'declared'): TrackingPlan => ({
  events: {
    purchase_completed: {
      required: ['order_id'],
      window_minutes: 15,
      reconcile: { match_key: 'order_id', web_originated: true, compare: [{ field: 'email', mode: 'normalized' }] },
      monitor_fields: [{ field: 'coupon', max_missing_rate: 0.5 }],
    },
  },
  webhooks: {},
  privacy: { browser_fields },
});

const event = {
  event_name: 'purchase_completed', event_type: 'conversion', timestamp: '2026-07-07T10:00:00Z',
  order_id: 'o1', value: 10, currency: 'BRL', source: 'browser',
  email: 'a@b.com', coupon: 'X', cpf: '000.000.000-00', phone: '+55 11 90000-0000',
} as unknown as CanonicalEvent;

describe('storableEvent', () => {
  it('keeps everything by default (self-host behaviour unchanged)', () => {
    expect(storableEvent(event, plan('all'))).toBe(event);
  });
  it('with declared, drops undeclared browser fields and keeps canonical and declared ones', () => {
    const kept = storableEvent(event, plan('declared')) as unknown as Record<string, unknown>;
    expect(kept).toMatchObject({ order_id: 'o1', value: 10, currency: 'BRL', email: 'a@b.com', coupon: 'X' });
    expect(kept).not.toHaveProperty('cpf');
    expect(kept).not.toHaveProperty('phone');
  });
  it('keeps only canonical fields for an event the plan does not declare', () => {
    const other = { ...event, event_name: 'newsletter_signup' } as unknown as CanonicalEvent;
    const kept = storableEvent(other, plan('declared')) as unknown as Record<string, unknown>;
    expect(kept).not.toHaveProperty('email');
    expect(kept.event_name).toBe('newsletter_signup');
  });
  it('leaves backend events alone (already reduced to the webhook map)', () => {
    const backend = { ...event, source: 'backend' } as unknown as CanonicalEvent;
    expect(storableEvent(backend, plan('declared'))).toBe(backend);
  });
});
