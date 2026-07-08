import { listDiscoveredEvents } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function DiscoveredPage() {
  const rows = await listDiscoveredEvents();
  return (
    <main>
      <h1>Discovered Events</h1>
      <p>Eventos que chegaram mas não estão no seu tracking plan. Copie os que quiser monitorar para o YAML.</p>
      {rows.length === 0 && <p>Nenhum evento não declarado ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Evento</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Campos observados</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Contagem</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.event_name}>
              <td>{r.event_name}</td>
              <td><code>{(r.observed_fields ?? []).join(', ')}</code></td>
              <td>{r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
