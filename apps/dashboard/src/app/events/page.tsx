import { listEvents } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function EventsPage() {
  const events = await listEvents();
  return (
    <main>
      <h1>Event Timeline</h1>
      {events.length === 0 && <p>Nenhum evento recebido ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Evento</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>order_id</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Recebido</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              <td>{e.event_name}</td>
              <td>{e.order_id ?? '—'}</td>
              <td>{new Date(e.received_at).toLocaleString('pt-BR')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
