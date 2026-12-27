import { parseTrackingPlan } from '@signaldoctor/tracking-plan';
import { listEventDestinations, groupDestinationsByEvent } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { getStoredPlan, readFilePlan } from '../../lib/plans.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';

export const dynamic = 'force-dynamic';

export default async function DestinationsPage() {
  const projectId = await currentProjectId();
  const [rows, stored, file] = await Promise.all([listEventDestinations(projectId), getStoredPlan(projectId), readFilePlan(projectId)]);
  const grouped = groupDestinationsByEvent(rows);
  const text = stored?.yaml ?? file?.yaml;
  const parsed = text ? parseTrackingPlan(text) : null;
  const expected = (event: string) => {
    const e = parsed?.ok ? parsed.plan.events[event]?.expected_destinations : undefined;
    return e ? `${e.destinations.join(', ')} (alert above ${Math.round(e.max_missing_rate * 100)}% missing)` : '—';
  };
  return (
    <>
      <PageHeader title="Destinations" description="Which analytics tools each browser event actually reached, as observed in the browser. An absent destination alone may be an ad blocker or consent; set expected_destinations in the tracking plan to be alerted when one is missing on too many events in an hour (destination_missing)." />
      <DataTable
        emptyLabel="No destinations observed yet."
        columns={[{ key: 'event', label: 'Event' }, { key: 'dests', label: 'Observed destinations' }, { key: 'exp', label: 'Expected' }]}
        rows={grouped.map((g) => ({ key: g.event_name, cells: [g.event_name, g.destinations.join(', '), expected(g.event_name)] }))}
      />
    </>
  );
}
