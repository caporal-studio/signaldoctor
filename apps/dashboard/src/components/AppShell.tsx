import type { ReactNode } from 'react';
import { NavLinks } from './NavLinks.js';
import { ThemeToggle } from './ThemeToggle.js';
import styles from './AppShell.module.css';

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>SignalDoctor</div>
        <NavLinks />
        <div className={styles.footer}><ThemeToggle /></div>
      </aside>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
