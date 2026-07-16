export type Theme = 'dark' | 'light';

export function resolveInitialTheme(prefersDark: boolean, stored: string | null): Theme {
  if (stored === 'dark' || stored === 'light') return stored;
  return prefersDark ? 'dark' : 'light';
}
