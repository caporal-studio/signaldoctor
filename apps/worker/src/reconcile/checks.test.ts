import { describe, it, expect } from 'vitest';
import { classifyReconciliation } from './checks.js';
import type { ReconRecord, ReconSettings } from './types.js';

const settings: ReconSettings = {
  backendIsSourceOfTruth: false,
  reconciliationWindowMinutes: 60,
  webOriginated: true,
  compare: [{ field: 'value', mode: 'numeric', tolerance: 0.01 }, { field: 'currency', mode: 'normalized' }],
};
const base: ReconRecord = {
  matchKey: 'o1', backendFields: null, browserFields: null,
  hasBackend: false, hasBrowser: false, firstSeenAt: '2026-07-08T10:00:00.000Z',
};
const withinWindow = '2026-07-08T10:30:00.000Z';
const afterWindow = '2026-07-08T11:30:00.000Z';
const settingsWeb = { ...settings, webOriginated: true };
const settingsNonWeb = { ...settings, webOriginated: false };

describe('classifyReconciliation', () => {
  it('matched when all compared fields agree', () => {
    const rec = { ...base, hasBackend: true, hasBrowser: true,
      backendFields: { value: 100, currency: 'BRL' }, browserFields: { value: 100, currency: 'brl' } };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('matched');
    expect(r?.checkName).toBeNull();
  });
  it('field_mismatch lists the diverging field(s)', () => {
    const rec = { ...base, hasBackend: true, hasBrowser: true,
      backendFields: { value: 100, currency: 'BRL' }, browserFields: { value: 100, currency: 'USD' } };
    const r = classifyReconciliation(rec, settings, afterWindow);
    expect(r?.status).toBe('field_mismatch');
    expect(r?.checkName).toBe('reconcile_field_mismatch');
    expect((r?.evidence.diffs as unknown[])).toHaveLength(1);
  });
  it('backend-only within window → null', () => {
    const rec = { ...base, hasBackend: true, backendFields: { value: 100 } };
    expect(classifyReconciliation(rec, settingsWeb, withinWindow)).toBeNull();
  });
  it('backend-only after window → orphan_backend critical', () => {
    const rec = { ...base, hasBackend: true, backendFields: { value: 100 } };
    const r = classifyReconciliation(rec, settingsWeb, afterWindow);
    expect(r?.status).toBe('orphan_backend');
    expect(r?.checkName).toBe('reconcile_orphan_backend');
  });
  it('backend-only with web_originated=false returns null (no false orphan)', () => {
    const rec = { ...base, hasBackend: true, backendFields: { value: 100 } };
    expect(classifyReconciliation(rec, settingsNonWeb, afterWindow)).toBeNull();
  });
  it('backend-only with web_originated=true after window → orphan_backend', () => {
    const rec = { ...base, hasBackend: true, backendFields: { value: 100 } };
    const r = classifyReconciliation(rec, settingsWeb, afterWindow);
    expect(r?.status).toBe('orphan_backend');
    expect(r?.checkName).toBe('reconcile_orphan_backend');
  });
  it('backend-only with web_originated=true within window → null (unchanged)', () => {
    const rec = { ...base, hasBackend: true, backendFields: { value: 100 } };
    expect(classifyReconciliation(rec, settingsWeb, withinWindow)).toBeNull();
  });
  it('browser-only lock off → null', () => {
    const rec = { ...base, hasBrowser: true, browserFields: { value: 100 } };
    expect(classifyReconciliation(rec, settings, afterWindow)).toBeNull();
  });
  it('browser-only lock on after window → orphan_browser', () => {
    const rec = { ...base, hasBrowser: true, browserFields: { value: 100 } };
    const r = classifyReconciliation(rec, { ...settings, backendIsSourceOfTruth: true }, afterWindow);
    expect(r?.status).toBe('orphan_browser');
  });
  it('neither side → null', () => {
    expect(classifyReconciliation(base, settings, afterWindow)).toBeNull();
  });
});
