import { listIncidents, formatIncidentTitle } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function IncidentsPage() {
  const incidents = await listIncidents();
  return (
    <main>
      <h1>Incident Inbox</h1>
      {incidents.length === 0 && <p>Nenhum incidente ainda.</p>}
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {incidents.map((i) => (
          <li key={i.id} style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12, marginBottom: 8 }}>
            <div>{formatIncidentTitle(i)}</div>
            <small>
              {i.check_name} · {i.status} · {new Date(i.last_seen).toLocaleString('pt-BR')}
            </small>
            <pre style={{ background: '#f6f6f6', padding: 8, overflowX: 'auto' }}>
              {JSON.stringify(i.evidence, null, 2)}
            </pre>
          </li>
        ))}
      </ul>
    </main>
  );
}
