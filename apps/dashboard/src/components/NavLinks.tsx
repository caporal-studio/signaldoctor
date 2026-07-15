'use client';
import { usePathname } from 'next/navigation';
import { NAV_GROUPS, isActive } from '../lib/nav.js';
import styles from './NavLinks.module.css';

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className={styles.nav}>
      {NAV_GROUPS.map((group, gi) => (
        <ul key={gi} className={styles.group}>
          {group.map((item) => (
            <li key={item.href}>
              <a href={item.href} className={`${styles.link} ${isActive(pathname, item.href) ? styles.active : ''}`}
                aria-current={isActive(pathname, item.href) ? 'page' : undefined}>
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}
