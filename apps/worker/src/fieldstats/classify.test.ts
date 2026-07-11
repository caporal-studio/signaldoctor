import { describe, it, expect } from 'vitest';
import { classifyFieldBreak } from './classify.js';

const cfg = { maxMissingRate: 0.05, minVolume: 30, jumpFactor: 2 };
const base = { eventName: 'add_to_cart', field: 'price', windowStart: '2026-07-09T14:00:00.000Z', cfg };

describe('classifyFieldBreak', () => {
  it('fires when over max rate, jumped, and volume sufficient', () => {
    const r = classifyFieldBreak({ ...base, current: { total: 100, missing: 41 }, previousRate: 0.02 });
    expect(r?.checkName).toBe('field_break');
    expect(r?.evidence.current_rate).toBeCloseTo(0.41, 5);
    expect(r?.evidence.previous_rate).toBe(0.02);
    expect(r?.evidence.field).toBe('price');
  });
  it('does NOT fire when within max_missing_rate (e.g. coupon at 85% with high threshold)', () => {
    const couponCfg = { ...cfg, maxMissingRate: 0.9 };
    const r = classifyFieldBreak({ ...base, field: 'coupon_code', current: { total: 100, missing: 85 }, previousRate: 0.8, cfg: couponCfg });
    expect(r).toBeNull();
  });
  it('does NOT fire on a small fluctuation (both under max rate)', () => {
    const r = classifyFieldBreak({ ...base, current: { total: 100, missing: 8 }, previousRate: 0.05 });
    // 8% > 5% max, but it must ALSO have jumped >= 2x vs previous 5% → 0.08 >= 0.10? no → no fire
    expect(r).toBeNull();
  });
  it('does NOT fire below minimum volume', () => {
    const r = classifyFieldBreak({ ...base, current: { total: 10, missing: 9 }, previousRate: 0.0 });
    expect(r).toBeNull();
  });
  it('fires from a zero previous rate when over max and volume sufficient', () => {
    const r = classifyFieldBreak({ ...base, current: { total: 50, missing: 20 }, previousRate: 0 });
    expect(r?.checkName).toBe('field_break');
  });
});
