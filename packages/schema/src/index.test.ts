import { describe, it, expect } from 'vitest';
import { validateEvent, REQUIRED_FIELDS_BY_EVENT } from './index.js';

const validPurchase = {
  event_name: 'purchase_completed',
  event_type: 'conversion',
  timestamp: '2026-07-07T10:00:00Z',
  order_id: 'order_789',
  value: 249.9,
  currency: 'BRL',
};

describe('validateEvent', () => {
  it('accepts a valid purchase event', () => {
    const r = validateEvent(validPurchase);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.order_id).toBe('order_789');
  });

  it('rejects a missing event_name', () => {
    const r = validateEvent({ ...validPurchase, event_name: undefined });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.errors.join(' ')).toMatch(/event_name/);
  });

  it('rejects a negative value', () => {
    const r = validateEvent({ ...validPurchase, value: -1 });
    expect(r.success).toBe(false);
  });

  it('accepts a non-standard currency (no longer enum-locked)', () => {
    const r = validateEvent({
      event_name: 'purchase_completed',
      event_type: 'conversion',
      timestamp: '2026-07-08T10:00:00Z',
      order_id: 'o1',
      value: 10,
      currency: 'GBP',
      source: 'browser',
    });
    expect(r.success).toBe(true);
  });

  it('exposes required fields for purchase_completed', () => {
    expect(REQUIRED_FIELDS_BY_EVENT['purchase_completed']).toEqual(
      expect.arrayContaining(['order_id', 'value', 'currency']),
    );
  });
});

describe('source field', () => {
  it("defaults source to 'browser' when absent", () => {
    const r = validateEvent(validPurchase);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.source).toBe('browser');
  });

  it("accepts source 'backend'", () => {
    const r = validateEvent({ ...validPurchase, source: 'backend' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.source).toBe('backend');
  });

  it('rejects an unknown source', () => {
    const r = validateEvent({ ...validPurchase, source: 'server' });
    expect(r.success).toBe(false);
  });
});

describe('agnostic custom fields', () => {
  it('preserves arbitrary custom fields via passthrough (agnostic events)', () => {
    const r = validateEvent({
      event_name: 'lead_captured',
      event_type: 'lead',
      timestamp: '2026-07-08T10:00:00Z',
      source: 'backend',
      lead_id: 'L123',
      email: 'User@X.com',
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect((r.data as Record<string, unknown>).lead_id).toBe('L123');
      expect((r.data as Record<string, unknown>).email).toBe('User@X.com');
    }
  });
});
