import { listDiscoveredEvents } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';

export const dynamic = 'force-dynamic';

export default async function DiscoveredPage() {
  const rows = await listDiscoveredEvents(await currentProjectId());
  return (
    <>
      <PageHeader title="Discovered Events" description="Events that arrived but aren't in your tracking plan. Copy the ones worth monitoring into the YAML." />
      <DataTable
        emptyLabel="No undeclared events yet."
        columns={[{ key: 'event', label: 'Event' }, { key: 'fields', label: 'Observed fields' }, { key: 'count', label: 'Count', align: 'right' }]}
        rows={rows.map((r) => ({ key: r.event_name, cells: [r.event_name, <code>{(r.observed_fields ?? []).join(', ')}</code>, r.count] }))}
      />
    </>
  );
}
