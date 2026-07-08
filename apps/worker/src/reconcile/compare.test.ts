import { describe, it, expect } from 'vitest';
import { compareField, compareFields } from './compare.js';

describe('compareField', () => {
  it('exact: string equality, case-sensitive', () => {
    expect(compareField({ field: 'currency', mode: 'exact' }, 'BRL', 'BRL').equal).toBe(true);
    expect(compareField({ field: 'currency', mode: 'exact' }, 'BRL', 'brl').equal).toBe(false);
  });

  it('exact: coerces to string so 1 == "1"', () => {
    expect(compareField({ field: 'q', mode: 'exact' }, 1, '1').equal).toBe(true);
  });

  it('numeric: within tolerance matches, beyond does not', () => {
    expect(compareField({ field: 'value', mode: 'numeric', tolerance: 0.01 }, 100, 100.005).equal).toBe(true);
    expect(compareField({ field: 'value', mode: 'numeric', tolerance: 0.01 }, 100, 100.5).equal).toBe(false);
  });

  it('numeric: default tolerance 0 requires exact numeric equality', () => {
    expect(compareField({ field: 'value', mode: 'numeric' }, 100, 100).equal).toBe(true);
    expect(compareField({ field: 'value', mode: 'numeric' }, 100, 100.01).equal).toBe(false);
  });

  it('normalized: trims + lowercases', () => {
    expect(compareField({ field: 'email', mode: 'normalized' }, 'User@X.com ', 'user@x.com').equal).toBe(true);
    expect(compareField({ field: 'email', mode: 'normalized' }, 'a@x.com', 'b@x.com').equal).toBe(false);
  });
});

describe('compareFields', () => {
  it('returns only diverging fields', () => {
    const specs = [
      { field: 'value', mode: 'numeric' as const, tolerance: 0.01 },
      { field: 'currency', mode: 'normalized' as const },
    ];
    const diffs = compareFields(specs, { value: 100, currency: 'BRL' }, { value: 100, currency: 'USD' });
    expect(diffs).toEqual([{ field: 'currency', backend: 'BRL', browser: 'USD' }]);
  });

  it('returns empty array when all fields match', () => {
    const specs = [{ field: 'value', mode: 'numeric' as const, tolerance: 0.01 }];
    expect(compareFields(specs, { value: 100 }, { value: 100.005 })).toEqual([]);
  });
});
