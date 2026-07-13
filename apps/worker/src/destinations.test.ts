import { describe, it, expect } from 'vitest';
import { sanitizeDestinations } from './destinations.js';

describe('sanitizeDestinations', () => {
  it('keeps only distinct non-empty strings', () => {
    expect(sanitizeDestinations(['ga4', 'meta', 'ga4']).sort()).toEqual(['ga4', 'meta']);
  });
  it('drops non-string and empty entries', () => {
    expect(sanitizeDestinations(['ga4', 42, null, '', {}, 'meta'] as unknown)).toEqual(['ga4', 'meta']);
  });
  it('returns [] for a non-array', () => {
    expect(sanitizeDestinations('ga4' as unknown)).toEqual([]);
    expect(sanitizeDestinations(undefined)).toEqual([]);
  });
});
