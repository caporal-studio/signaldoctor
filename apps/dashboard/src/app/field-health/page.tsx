import { listFieldStats, missingRate } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';

export const dynamic = 'force-dynamic';

export default async function FieldHealthPage() {
  const rows = await listFieldStats(await currentProjectId());
  return (
    <>
      <PageHeader title="Field Health" description="Missing-rate per monitored field, per time window. A jump means the tagging broke." />
      <DataTable
        emptyLabel="No monitored fields yet."
        columns={[{ key: 'event', label: 'Event' }, { key: 'field', label: 'Field' }, { key: 'window', label: 'Window' }, { key: 'missing', label: 'Missing', align: 'right' }, { key: 'volume', label: 'Volume', align: 'right' }]}
        rows={rows.map((r, i) => ({ key: `${r.event_name}-${r.field}-${r.window_start}-${i}`, cells: [r.event_name, <code>{r.field}</code>, new Date(r.window_start).toLocaleString(), `${(missingRate(r) * 100).toFixed(0)}%`, r.total] }))}
      />
    </>
  );
}
