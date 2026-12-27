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
  source: 'browser',
};

describe('checkDuplicateEvent', () => {
  it('returns null when no prior event exists', () => {
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', evt, null)).toBeNull();
  });

  it('flags a duplicate when the two server intake times are within 1000ms', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.000Z' };
    const r = checkDuplicateEvent('2026-07-07T10:00:00.500Z', evt, prior);
    expect(r?.checkName).toBe('duplicate_event');
    expect(r?.evidence.order_id).toBe('o1');
    expect(r?.evidence.delta_ms).toBe(500);
  });

  it('does not flag when the server-time gap exceeds 1000ms', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.000Z' };
    expect(checkDuplicateEvent('2026-07-07T10:00:02.000Z', evt, prior)).toBeNull();
  });

  it('flags a duplicate even when the client timestamp is far in the past (regression: must use server time, not client time)', () => {
    // Both events carry an ancient client timestamp, but arrive at the server 400ms apart.
    const ancient = { ...evt, timestamp: '2020-01-01T00:00:00.000Z' };
    const prior = { order_id: 'o1', received_at: '2026-07-07T15:00:00.000Z' };
    const r = checkDuplicateEvent('2026-07-07T15:00:00.400Z', ancient, prior);
    expect(r?.checkName).toBe('duplicate_event');
    expect(r?.evidence.delta_ms).toBe(400);
  });

  it('does not flag the backend confirmation of a browser purchase as a duplicate (regression)', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.100Z', event_name: 'purchase_completed', source: 'browser' };
    const backend = { ...evt, source: 'backend' as const };
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', backend, prior)).toBeNull();
  });

  it('does not flag a different event for the same order', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.100Z', event_name: 'checkout_started', source: 'browser' };
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', evt, prior)).toBeNull();
  });

  it('still flags a resend from the same source and event', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.100Z', event_name: 'purchase_completed', source: 'browser' };
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', evt, prior)?.checkName).toBe('duplicate_event');
  });

  it('does not flag a store webhook that fires again for a status transition', () => {
    const prior = { order_id: 'o1', received_at: '2026-07-07T10:00:00.100Z', event_name: 'purchase_completed', source: 'backend', status: 'processing' };
    const completed = { ...evt, source: 'backend' as const, status: 'completed' } as CanonicalEvent;
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', completed, prior)).toBeNull();
    const sameStatus = { ...evt, source: 'backend' as const, status: 'processing' } as CanonicalEvent;
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', sameStatus, prior)?.checkName).toBe('duplicate_event');
  });

  it('returns null when event has no order_id', () => {
    const noOrder = { ...evt, order_id: undefined };
    expect(checkDuplicateEvent('2026-07-07T10:00:00.500Z', noOrder, null)).toBeNull();
  });
});
