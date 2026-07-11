import { listFieldStats, missingRate } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function FieldHealthPage() {
  const rows = await listFieldStats();
  return (
    <main>
      <h1>Field Health</h1>
      <p>Taxa de ausência por campo monitorado, por janela de tempo. Um salto indica que o tagueamento quebrou.</p>
      {rows.length === 0 && <p>Nenhum campo monitorado ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Evento</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Campo</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Janela</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Ausência</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Volume</th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.event_name}-${r.field}-${r.window_start}-${i}`}>
              <td>{r.event_name}</td>
              <td><code>{r.field}</code></td>
              <td>{new Date(r.window_start).toLocaleString('pt-BR')}</td>
              <td>{(missingRate(r) * 100).toFixed(0)}%</td>
              <td>{r.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
