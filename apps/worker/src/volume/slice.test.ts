import { describe, it, expect } from 'vitest';
import { hourStart, sliceOf } from './slice.js';

describe('hourStart', () => {
  it('floors to the hour', () => {
    expect(hourStart('2026-07-11T14:37:12.000Z')).toBe('2026-07-11T14:00:00.000Z');
  });
});
describe('sliceOf', () => {
  it('derives UTC dow (0=Sun) and hour', () => {
    // 2026-07-11 is a Saturday → dow 6
    expect(sliceOf('2026-07-11T14:00:00.000Z')).toEqual({ dow: 6, hour: 14 });
    // 2026-07-12 is a Sunday → dow 0
    expect(sliceOf('2026-07-12T03:00:00.000Z')).toEqual({ dow: 0, hour: 3 });
  });
});
