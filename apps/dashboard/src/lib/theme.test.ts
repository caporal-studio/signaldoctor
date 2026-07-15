import { describe, it, expect } from 'vitest';
import { resolveInitialTheme } from './theme.js';

describe('resolveInitialTheme', () => {
  it('honors a stored preference over the OS signal', () => {
    expect(resolveInitialTheme(true, 'light')).toBe('light');
    expect(resolveInitialTheme(false, 'dark')).toBe('dark');
  });
  it('defaults to light when nothing is stored and OS is not dark', () => {
    expect(resolveInitialTheme(false, null)).toBe('light');
  });
  it('uses dark when the OS prefers dark and nothing is stored', () => {
    expect(resolveInitialTheme(true, null)).toBe('dark');
  });
  it('ignores an invalid stored value (falls back to light here)', () => {
    expect(resolveInitialTheme(false, 'purple')).toBe('light');
  });
});
