import { listEventDestinations, groupDestinationsByEvent } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';

export const dynamic = 'force-dynamic';

export default async function DestinationsPage() {
  const grouped = groupDestinationsByEvent(await listEventDestinations(await currentProjectId()));
  return (
    <>
      <PageHeader title="Destinations" description="Which analytics tools each browser event actually reached, as observed in the browser. Shows only what was observed — an absent destination doesn't by itself mean it failed (could be adblock/consent)." />
      <DataTable
        emptyLabel="No destinations observed yet."
        columns={[{ key: 'event', label: 'Event' }, { key: 'dests', label: 'Observed destinations' }]}
        rows={grouped.map((g) => ({ key: g.event_name, cells: [g.event_name, g.destinations.join(', ')] }))}
      />
    </>
  );
}
