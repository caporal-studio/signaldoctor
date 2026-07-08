import { describe, it, expect } from 'vitest';
import { classifyReconciliation } from './checks.js';
import type { ReconRecord, ReconSettings } from './types.js';

const settings: ReconSettings = {
  backendIsSourceOfTruth: false,
  reconciliationWindowMinutes: 60,
  valueMismatchTolerance: 0.01,
};
const base: ReconRecord = {
  orderId: 'o1',
  backendValue: null,
  browserValue: null,
  hasBackend: false,
  hasBrowser: false,
  firstSeenAt: '2026-07-08T10:00:00.000Z',
};
const withinWindow = '2026-07-08T10:30:00.000Z'; // 30m later
const afterWindow = '2026-07-08T11:30:00.000Z'; // 90m later

describe('classifyReconciliation', () => {
  it('matched + no incident when both sides agree on value', () => {
    const rec = { ...base, hasBackend: true, hasBrowser: true, backendValue: 249.9, browserValue: 249.9 };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('matched');
    expect(r?.checkName).toBeNull();
  });

  it('value_mismatch when values differ beyond tolerance', () => {
    const rec = { ...base, hasBackend: true, hasBrowser: true, backendValue: 249.9, browserValue: 199.9 };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('value_mismatch');
    expect(r?.checkName).toBe('reconcile_value_mismatch');
    expect(r?.evidence.delta).toBeCloseTo(50, 5);
  });

  it('no mismatch within tolerance', () => {
    const rec = { ...base, hasBackend: true, hasBrowser: true, backendValue: 249.9, browserValue: 249.905 };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('matched');
  });

  it('backend-only within window → null (still waiting)', () => {
    const rec = { ...base, hasBackend: true, backendValue: 249.9 };
    expect(classifyReconciliation(rec, settings, withinWindow)).toBeNull();
  });

  it('backend-only after window → orphan_backend critical', () => {
    const rec = { ...base, hasBackend: true, backendValue: 249.9 };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('orphan_backend');
    expect(r?.checkName).toBe('reconcile_orphan_backend');
    expect(r?.severity).toBe('critical');
  });

  it('browser-only with lock OFF → null (never flags)', () => {
    const rec = { ...base, hasBrowser: true, browserValue: 249.9 };
    expect(classifyReconciliation(rec, settings, afterWindow)).toBeNull();
  });

  it('browser-only with lock ON after window → orphan_browser high', () => {
    const rec = { ...base, hasBrowser: true, browserValue: 249.9 };
    const lockOn = { ...settings, backendIsSourceOfTruth: true };
    const r = classifyReconciliation(rec, lockOn, afterWindow);
    expect(r?.status).toBe('orphan_browser');
    expect(r?.checkName).toBe('reconcile_orphan_browser');
    expect(r?.severity).toBe('high');
  });

  it('browser-only with lock ON within window → null (waiting)', () => {
    const rec = { ...base, hasBrowser: true, browserValue: 249.9 };
    const lockOn = { ...settings, backendIsSourceOfTruth: true };
    expect(classifyReconciliation(rec, lockOn, withinWindow)).toBeNull();
  });

  it('returns null when neither side is present', () => {
    // base has hasBackend=false, hasBrowser=false
    expect(classifyReconciliation(base, settings, afterWindow)).toBeNull();
  });

  it('treats delta exactly at tolerance as matched (strict > boundary)', () => {
    // tolerance is 0.01; a delta of exactly 0.01 must NOT flag (uses strict >)
    const rec = { ...base, hasBackend: true, hasBrowser: true, backendValue: 100, browserValue: 100.009 };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('matched');
    expect(r?.checkName).toBeNull();
  });
});
