'use client';
import { useState } from 'react';
import type { Theme } from '../lib/theme.js';
import styles from './ThemeToggle.module.css';

function currentTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (typeof document === 'undefined' ? 'light' : currentTheme()));
  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('sd-theme', next);
    setTheme(next);
  }
  return (
    <button type="button" onClick={toggle} className={styles.toggle}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
      {theme === 'dark' ? '☀︎' : '☾'}
    </button>
  );
}
