import { describe, it, expect } from 'vitest';
import { checkMissingRequiredField } from './missing-required-field.js';
import type { CanonicalEvent } from '@signaldoctor/schema';

const base: CanonicalEvent = {
  event_name: 'purchase_completed',
  event_type: 'conversion',
  timestamp: '2026-07-07T10:00:00Z',
  order_id: 'o1',
  value: 10,
  currency: 'BRL',
  source: 'browser',
};

describe('checkMissingRequiredField', () => {
  it('returns null when all required fields present', () => {
    expect(checkMissingRequiredField(base)).toBeNull();
  });

  it('flags a missing required field', () => {
    const r = checkMissingRequiredField({ ...base, value: undefined });
    expect(r).not.toBeNull();
    expect(r?.checkName).toBe('missing_required_field');
    expect(r?.evidence.missing).toContain('value');
  });

  it('returns null for events with no defined requirements', () => {
    expect(checkMissingRequiredField({ ...base, event_name: 'page_view' })).toBeNull();
  });
});
