import { listReconciliations, reconciliationSummary, formatReconStatus } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function ReconciliationPage() {
  const [rows, summary] = await Promise.all([listReconciliations(), reconciliationSummary()]);
  return (
    <main>
      <h1>Reconciliation</h1>
      <p>
        Registros: {summary.total} · Reconciliados: {summary.matched} · Sem evento de browser:{' '}
        {summary.orphan_backend} · Sem registro no backend: {summary.orphan_browser} · Divergências de campos:{' '}
        {summary.field_mismatch}
      </p>
      {rows.length === 0 && <p>Nenhuma reconciliação ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>match_key</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Status</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Backend</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Browser</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Primeiro visto</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.match_key}>
              <td>{r.match_key}</td>
              <td>{formatReconStatus(r.status)}</td>
              <td><code>{r.backend_fields ? JSON.stringify(r.backend_fields) : '—'}</code></td>
              <td><code>{r.browser_fields ? JSON.stringify(r.browser_fields) : '—'}</code></td>
              <td>{new Date(r.first_seen_at).toLocaleString('pt-BR')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
