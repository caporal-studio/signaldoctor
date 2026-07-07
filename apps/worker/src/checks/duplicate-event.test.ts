import { describe, it, expect } from 'vitest';
import { checkDuplicateEvent } from './duplicate-event.js';
import type { CanonicalEvent } from '@signaldoctor/schema';

const evt: CanonicalEvent = {
  event_name: 'purchase_completed',
  event_type: 'conversion',
  timestamp: '2026-07-07T10:00:00.500Z',
  order_id: 'o1',
  value: 10,
  currency: 'BRL',
};

describe('checkDuplicateEvent', () => {
  it('returns null when no prior event exists', () => {
    expect(checkDuplicateEvent(evt, null)).toBeNull();
  });

  it('flags a duplicate within 1000ms', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.000Z' };
    const r = checkDuplicateEvent(evt, prior);
    expect(r?.checkName).toBe('duplicate_event');
    expect(r?.evidence.order_id).toBe('o1');
  });

  it('does not flag when gap exceeds 1000ms', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.000Z' };
    const late = { ...evt, timestamp: '2026-07-07T10:00:02.000Z' };
    expect(checkDuplicateEvent(late, prior)).toBeNull();
  });

  it('returns null when event has no order_id', () => {
    const noOrder = { ...evt, order_id: undefined };
    expect(checkDuplicateEvent(noOrder, null)).toBeNull();
  });
});
