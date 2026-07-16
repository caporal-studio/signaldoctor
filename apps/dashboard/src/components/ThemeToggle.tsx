'use client';
import { useEffect, useState } from 'react';
import type { Theme } from '../lib/theme.js';
import styles from './ThemeToggle.module.css';

export function ThemeToggle() {
  // First render must match the server markup (no DOM read) to avoid a hydration mismatch.
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current);
  }, []);

  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('sd-theme', next);
    setTheme(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={styles.toggle}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      suppressHydrationWarning
    >
      {/* Until mounted, render a neutral, theme-agnostic glyph so server and client agree. */}
      {mounted ? (theme === 'dark' ? '☀︎' : '☾') : '◐'}
    </button>
  );
}
