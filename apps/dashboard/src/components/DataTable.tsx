import type { ReactNode } from 'react';
import styles from './DataTable.module.css';

export type Column = { key: string; label: string; align?: 'left' | 'right' };
export type Row = { key: string; cells: ReactNode[] };

export function DataTable({ columns, rows, emptyLabel }: { columns: Column[]; rows: Row[]; emptyLabel: string }) {
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className={styles.empty} colSpan={columns.length}>
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.key}>
                {r.cells.map((cell, i) => (
                  <td key={columns[i].key} style={{ textAlign: columns[i].align ?? 'left' }}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
