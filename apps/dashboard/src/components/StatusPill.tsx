import type { ReactNode } from 'react';
import type { PillKind } from '../lib/pill.js';
import styles from './StatusPill.module.css';

export function StatusPill({ kind, children }: { kind: PillKind; children: ReactNode }) {
  return <span className={`${styles.pill} ${styles[kind]}`}>{children}</span>;
}
