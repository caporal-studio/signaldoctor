import { listReconciliations, reconciliationSummary, formatReconStatus } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { DataTable } from '../../components/DataTable.js';
import { StatCards } from '../../components/StatCards.js';
import { StatusPill } from '../../components/StatusPill.js';
import { pillKindForReconStatus } from '../../lib/pill.js';

export const dynamic = 'force-dynamic';

export default async function ReconciliationPage() {
  const projectId = await currentProjectId();
  const [rows, summary] = await Promise.all([listReconciliations(projectId), reconciliationSummary(projectId)]);
  return (
    <>
      <PageHeader title="Reconciliation" description="Backend orders matched against browser events, one by one." />
      <StatCards items={[
        { label: 'Records', value: summary.total },
        { label: 'Reconciled', value: summary.matched },
        { label: 'No browser event', value: summary.orphan_backend },
        { label: 'No backend record', value: summary.orphan_browser },
        { label: 'Field mismatches', value: summary.field_mismatch },
      ]} />
      <div style={{ marginTop: 24 }}>
        <DataTable
          emptyLabel="No reconciliations yet."
          columns={[{ key: 'key', label: 'match_key' }, { key: 'status', label: 'Status' }, { key: 'backend', label: 'Backend' }, { key: 'browser', label: 'Browser' }, { key: 'seen', label: 'First seen' }]}
          rows={rows.map((r) => ({ key: r.match_key, cells: [
            r.match_key,
            <StatusPill kind={pillKindForReconStatus(r.status)}>{formatReconStatus(r.status)}</StatusPill>,
            <code>{r.backend_fields ? JSON.stringify(r.backend_fields) : '—'}</code>,
            <code>{r.browser_fields ? JSON.stringify(r.browser_fields) : '—'}</code>,
            new Date(r.first_seen_at).toLocaleString(),
          ] }))}
        />
      </div>
    </>
  );
}
