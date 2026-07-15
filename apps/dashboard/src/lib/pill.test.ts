import { describe, it, expect } from 'vitest';
import { pillKindForSeverity, pillKindForReconStatus } from './pill.js';

describe('pillKindForSeverity', () => {
  it('maps critical/warning and defaults to info', () => {
    expect(pillKindForSeverity('critical')).toBe('critical');
    expect(pillKindForSeverity('warning')).toBe('warning');
    expect(pillKindForSeverity('whatever')).toBe('info');
  });
});
describe('pillKindForReconStatus', () => {
  it('maps matched=ok, orphan/mismatch=critical, else info', () => {
    expect(pillKindForReconStatus('matched')).toBe('ok');
    expect(pillKindForReconStatus('orphan_backend')).toBe('critical');
    expect(pillKindForReconStatus('field_mismatch')).toBe('critical');
    expect(pillKindForReconStatus('pending')).toBe('info');
  });
});
