import { listHourlyCounts, listVolumeBaseline, annotateHourlyCounts } from '../../lib/queries.js';

export const dynamic = 'force-dynamic';

const th = { textAlign: 'left', borderBottom: '1px solid #ccc' } as const;

function statusLabel(status: 'drop' | 'ok' | 'learning'): { text: string; color: string } {
  if (status === 'drop') return { text: 'Queda', color: '#b00020' };
  if (status === 'learning') return { text: 'Aprendendo', color: '#8a6d00' };
  return { text: 'OK', color: '#1a7f37' };
}

export default async function VolumePage() {
  const [counts, baseline] = await Promise.all([listHourlyCounts(), listVolumeBaseline()]);
  const rows = annotateHourlyCounts(counts, baseline);
  return (
    <main>
      <h1>Volume</h1>
      <p>Contagem horária de eventos comparada à linha de base aprendida da fatia (dia da semana × hora). Uma queda abaixo do esperado indica possível falha de tagueamento — a tag pode ter parado de disparar.</p>

      <h2>Contagem horária recente</h2>
      {rows.length === 0 && <p>Nenhuma contagem registrada ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={th}>Evento</th>
          <th style={th}>Hora</th>
          <th style={th}>Volume</th>
          <th style={th}>Esperado</th>
          <th style={th}>% do esperado</th>
          <th style={th}>Status</th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => {
            const s = statusLabel(r.status);
            return (
              <tr key={`${r.event_name}-${r.hour_start}-${i}`} style={r.status === 'drop' ? { background: '#fdecef' } : undefined}>
                <td>{r.event_name}</td>
                <td>{new Date(r.hour_start).toLocaleString('pt-BR')}</td>
                <td>{r.count}</td>
                <td>{r.expected === null ? '—' : Math.round(r.expected)}</td>
                <td>{r.ratio === null ? '—' : `${Math.round(r.ratio * 100)}%`}</td>
                <td style={{ color: s.color, fontWeight: r.status === 'drop' ? 700 : 400 }}>{s.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Linha de base aprendida</h2>
      {baseline.length === 0 && <p>Nenhuma linha de base aprendida ainda.</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr>
          <th style={th}>Evento</th>
          <th style={th}>Dia da semana</th>
          <th style={th}>Hora</th>
          <th style={th}>Esperado</th>
          <th style={th}>Amostras</th>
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
