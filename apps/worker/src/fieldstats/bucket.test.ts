import { describe, it, expect } from 'vitest';
import { windowStart, isFieldMissing } from './bucket.js';

describe('windowStart', () => {
  it('floors to the 15-min clock-aligned bucket', () => {
    expect(windowStart('2026-07-09T14:07:33.000Z', 15)).toBe('2026-07-09T14:00:00.000Z');
    expect(windowStart('2026-07-09T14:22:00.000Z', 15)).toBe('2026-07-09T14:15:00.000Z');
  });
  it('respects a different window size', () => {
    expect(windowStart('2026-07-09T14:07:00.000Z', 10)).toBe('2026-07-09T14:00:00.000Z');
    expect(windowStart('2026-07-09T14:11:00.000Z', 10)).toBe('2026-07-09T14:10:00.000Z');
  });
});

describe('isFieldMissing', () => {
  it('true when absent or null, false otherwise', () => {
    expect(isFieldMissing({ a: 1 }, 'b')).toBe(true);
    expect(isFieldMissing({ b: null }, 'b')).toBe(true);
    expect(isFieldMissing({ b: 0 }, 'b')).toBe(false);   // 0 is present
    expect(isFieldMissing({ b: '' }, 'b')).toBe(false);  // '' is present
    expect(isFieldMissing({ b: 'x' }, 'b')).toBe(false);
  });
});
