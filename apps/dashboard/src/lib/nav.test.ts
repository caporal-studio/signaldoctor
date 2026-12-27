import { describe, it, expect } from 'vitest';
import { NAV_GROUPS, isActive } from './nav.js';

describe('nav', () => {
  it('lists the seven data screens and the three setup screens', () => {
    const hrefs = NAV_GROUPS.flat().map((i) => i.href);
    expect(hrefs).toEqual(['/incidents', '/reconciliation', '/volume', '/destinations', '/field-health', '/events', '/discovered', '/install', '/plan', '/alerts']);
  });
  it('marks the exact path active', () => {
    expect(isActive('/volume', '/volume')).toBe(true);
    expect(isActive('/volume', '/events')).toBe(false);
  });
  it('treats the root as incidents active', () => {
    expect(isActive('/', '/incidents')).toBe(true);
  });
});
