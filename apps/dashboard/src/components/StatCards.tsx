import styles from './StatCards.module.css';

export type StatItem = { label: string; value: string | number };

export function StatCards({ items }: { items: StatItem[] }) {
  return (
    <div className={styles.grid}>
      {items.map((item) => (
        <div key={item.label} className={styles.tile}>
          <div className={styles.value}>{item.value}</div>
          <div className={styles.label}>{item.label}</div>
        </div>
      ))}
    </div>
  );
}
