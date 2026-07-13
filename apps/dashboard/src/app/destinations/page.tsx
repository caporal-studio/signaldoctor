import { listEventDestinations, groupDestinationsByEvent } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

const th = { textAlign: 'left', borderBottom: '1px solid #ccc' } as const;

export default async function DestinationsPage() {
  const rows = await listEventDestinations();
  const grouped = groupDestinationsByEvent(rows);
  return (
    <main>
      <h1>Destinos</h1>
      <p>Ferramentas de analytics que cada evento de browser realmente atingiu, conforme observado no navegador. Mostra apenas o que foi observado — a ausência de um destino aqui não significa, por si só, que ele falhou (pode ser bloqueio/consentimento).</p>
      {grouped.length === 0 && <p>Nenhum destino observado ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={th}>Evento</th>
          <th style={th}>Destinos observados</th>
        </tr></thead>
        <tbody>
          {grouped.map((g) => (
            <tr key={g.event_name}>
              <td>{g.event_name}</td>
              <td>{g.destinations.join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
