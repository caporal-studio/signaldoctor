import { describe, it, expect } from 'vitest';
import { extractTrackingParams } from './params.js';

describe('extractTrackingParams', () => {
  it('extracts utm and click ids', () => {
    const p = extractTrackingParams(
      'https://x.com/?utm_source=google&utm_medium=cpc&utm_campaign=brand&gclid=abc',
    );
    expect(p).toEqual({
      utm_source: 'google',
      utm_medium: 'cpc',
      utm_campaign: 'brand',
      gclid: 'abc',
    });
  });

  it('returns empty object when no params present', () => {
    expect(extractTrackingParams('https://x.com/')).toEqual({});
  });
});
