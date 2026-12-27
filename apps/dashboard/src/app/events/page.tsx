import { listEvents } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';

export const dynamic = 'force-dynamic';

export default async function EventsPage() {
  const events = await listEvents(await currentProjectId());
  return (
    <>
      <PageHeader title="Event Timeline" description="Every event received, newest first." />
      <DataTable
        emptyLabel="No events received yet."
        columns={[{ key: 'event', label: 'Event' }, { key: 'order', label: 'order_id' }, { key: 'received', label: 'Received' }]}
        rows={events.map((e) => ({ key: e.id, cells: [e.event_name, e.order_id ?? '—', new Date(e.received_at).toLocaleString()] }))}
      />
    </>
  );
}
