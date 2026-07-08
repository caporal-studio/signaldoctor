import { describe, it, expect } from 'vitest';
import { checkMissingRequiredField } from './missing-required-field.js';
import type { CanonicalEvent } from '@signaldoctor/schema';

const base: CanonicalEvent = {
  event_name: 'purchase_completed', event_type: 'conversion', timestamp: '2026-07-08T10:00:00Z',
  order_id: 'o1', value: 10, currency: 'BRL', source: 'browser',
};

describe('checkMissingRequiredField', () => {
  it('returns null when all required fields present', () => {
    expect(checkMissingRequiredField(base, ['order_id', 'value', 'currency'])).toBeNull();
  });
  it('flags a missing required field', () => {
    const r = checkMissingRequiredField({ ...base, value: undefined }, ['order_id', 'value', 'currency']);
    expect(r?.checkName).toBe('missing_required_field');
    expect(r?.evidence.missing).toContain('value');
  });
  it('returns null when no required list is given (event not in plan)', () => {
    expect(checkMissingRequiredField(base, undefined)).toBeNull();
  });
  it('works for a non-purchase event', () => {
    const lead = { ...base, event_name: 'lead_captured' } as CanonicalEvent;
    const r = checkMissingRequiredField(lead, ['lead_id', 'email']);
    expect(r?.evidence.missing).toEqual(expect.arrayContaining(['lead_id', 'email']));
  });
});
