import { listHourlyCounts, listVolumeBaseline } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

export default async function VolumePage() {
  const counts = await listHourlyCounts();
  const baseline = await listVolumeBaseline();
  return (
    <main>
      <h1>Volume</h1>
      <p>Contagem horária de eventos e a linha de base aprendida por dia da semana e hora. Uma queda abaixo do esperado indica possível falha de tagueamento.</p>

      <h2>Contagem horária recente</h2>
      {counts.length === 0 && <p>Nenhuma contagem registrada ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Evento</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Hora</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Volume</th>
        </tr></thead>
        <tbody>
          {counts.map((r, i) => (
            <tr key={`${r.event_name}-${r.hour_start}-${i}`}>
              <td>{r.event_name}</td>
              <td>{new Date(r.hour_start).toLocaleString('pt-BR')}</td>
              <td>{r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Linha de base aprendida</h2>
      {baseline.length === 0 && <p>Nenhuma linha de base aprendida ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Evento</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Dia da semana</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Hora</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Esperado</th>
          <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc' }}>Amostras</th>
        </tr></thead>
        <tbody>
          {baseline.map((r, i) => (
            <tr key={`${r.event_name}-${r.dow}-${r.hour}-${i}`}>
              <td>{r.event_name}</td>
              <td>{r.dow}</td>
              <td>{r.hour}</td>
              <td>{Math.round(Number(r.avg_count))}</td>
              <td>{r.sample_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
