import { describe, it, expect } from 'vitest';
import { getPath, mapWebhookToEvent } from './map.js';
import type { WebhookSpec } from '@signaldoctor/tracking-plan';

describe('getPath', () => {
  it('reads a top-level key', () => {
    expect(getPath({ id: 'A1' }, 'id')).toBe('A1');
  });
  it('reads a nested key', () => {
    expect(getPath({ billing: { email: 'a@x.com' } }, 'billing.email')).toBe('a@x.com');
  });
  it('indexes arrays with numeric segments', () => {
    expect(getPath({ items: [{ total: 10 }] }, 'items.0.total')).toBe(10);
  });
  it('returns undefined for a missing intermediate', () => {
    expect(getPath({ a: {} }, 'a.b.c')).toBeUndefined();
  });
});

describe('mapWebhookToEvent', () => {
  const spec: WebhookSpec = {
    secret_env: 'S', event_name: 'purchase_completed',
    map: { order_id: 'id', value: 'total', currency: 'currency', email: 'billing.email' },
  };
  it('maps a woo-style payload to a canonical event with source backend', () => {
    const payload = { id: 'wc-99', total: 249.9, currency: 'BRL', billing: { email: 'Buyer@X.com' } };
    const ev = mapWebhookToEvent(spec, payload, '2026-07-08T10:00:00.000Z');
    expect(ev.event_name).toBe('purchase_completed');
    expect(ev.source).toBe('backend');
    expect(ev.order_id).toBe('wc-99');
    expect(ev.value).toBe(249.9);
    expect(ev.email).toBe('Buyer@X.com');
    expect(ev.timestamp).toBe('2026-07-08T10:00:00.000Z');
  });
  it('skips a mapped field whose path is absent', () => {
    const ev = mapWebhookToEvent(spec, { id: 'wc-1', total: 5, currency: 'BRL' }, '2026-07-08T10:00:00.000Z');
    expect('email' in ev).toBe(false);
  });
  it('skips a mapped field that resolves to a non-scalar (object/array)', () => {
    // A misconfigured map pointing `email` at the whole billing object must NOT
    // store the object — it fails loudly (field skipped) rather than storing garbage.
    const objMap: WebhookSpec = { secret_env: 'S', event_name: 'purchase_completed', map: { order_id: 'id', email: 'billing' } };
    const ev = mapWebhookToEvent(objMap, { id: 'wc-2', billing: { email: 'x@y.com' } }, '2026-07-08T10:00:00.000Z');
    expect(ev.order_id).toBe('wc-2');
    expect('email' in ev).toBe(false); // billing is an object → skipped
  });
  it('keeps scalar values including boolean and number zero', () => {
    const s: WebhookSpec = { secret_env: 'S', event_name: 'purchase_completed', map: { order_id: 'id', value: 'total', paid: 'paid' } };
    const ev = mapWebhookToEvent(s, { id: 'o', total: 0, paid: false }, '2026-07-08T10:00:00.000Z');
    expect(ev.value).toBe(0);      // 0 is a valid scalar, not skipped
    expect(ev.paid).toBe(false);   // false is a valid scalar, not skipped
  });
});
