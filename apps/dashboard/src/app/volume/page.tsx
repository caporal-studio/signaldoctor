import { listHourlyCounts, listVolumeBaseline, annotateHourlyCounts } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';
import { StatusPill } from '../../components/StatusPill.js';

export const dynamic = 'force-dynamic';

export default async function VolumePage() {
  const projectId = await currentProjectId();
  const [counts, baseline] = await Promise.all([listHourlyCounts(projectId), listVolumeBaseline(projectId)]);
  const rows = annotateHourlyCounts(counts, baseline);
  const pill = (s: 'drop' | 'ok' | 'learning') =>
    s === 'drop' ? <StatusPill kind="critical">Drop</StatusPill> : s === 'learning' ? <StatusPill kind="info">Learning</StatusPill> : <StatusPill kind="ok">OK</StatusPill>;
  return (
    <>
      <PageHeader title="Volume" description="Hourly event count vs. the learned baseline for its slice (day-of-week × hour). A drop below expected signals a tag that may have stopped firing." />
      <DataTable
        emptyLabel="No hourly counts yet."
        columns={[{ key: 'event', label: 'Event' }, { key: 'hour', label: 'Hour' }, { key: 'volume', label: 'Volume', align: 'right' }, { key: 'expected', label: 'Expected', align: 'right' }, { key: 'pct', label: '% of expected', align: 'right' }, { key: 'status', label: 'Status' }]}
        rows={rows.map((r, i) => ({ key: `${r.event_name}-${r.hour_start}-${i}`, cells: [r.event_name, new Date(r.hour_start).toLocaleString(), r.count, r.expected === null ? '—' : Math.round(r.expected), r.ratio === null ? '—' : `${Math.round(r.ratio * 100)}%`, pill(r.status)] }))}
      />
      <div style={{ marginTop: 28 }}>
        <PageHeader title="Learned baseline" />
        <DataTable
          emptyLabel="No baseline learned yet."
          columns={[{ key: 'event', label: 'Event' }, { key: 'dow', label: 'Day of week', align: 'right' }, { key: 'hour', label: 'Hour', align: 'right' }, { key: 'expected', label: 'Expected', align: 'right' }, { key: 'samples', label: 'Samples', align: 'right' }]}
          rows={baseline.map((r, i) => ({ key: `${r.event_name}-${r.dow}-${r.hour}-${i}`, cells: [r.event_name, r.dow, r.hour, Math.round(Number(r.avg_count)), r.sample_count] }))}
        />
      </div>
    </>
  );
}
