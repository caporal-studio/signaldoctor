import { listReconciliations, reconciliationSummary, formatReconStatus } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function ReconciliationPage() {
  const [rows, summary] = await Promise.all([listReconciliations(), reconciliationSummary()]);
  return (
    <main>
      <h1>Reconciliation</h1>
      <p>
        Pedidos: {summary.total} · Reconciliados: {summary.matched} · Compras sem browser:{' '}
        {summary.orphan_backend} · Eventos sem pedido: {summary.orphan_browser} · Divergências de campos:{' '}
        {summary.field_mismatch}
      </p>
      {rows.length === 0 && <p>Nenhuma reconciliação ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>order_id</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Status</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Backend</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Browser</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Primeiro visto</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.order_id}>
              <td>{r.order_id}</td>
              <td>{formatReconStatus(r.status)}</td>
              <td>{r.backend_value ?? '—'}</td>
              <td>{r.browser_value ?? '—'}</td>
              <td>{new Date(r.first_seen_at).toLocaleString('pt-BR')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
