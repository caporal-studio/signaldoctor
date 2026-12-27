import { currentProjectId, currentRole } from '../../lib/tenant.js';
import { hasRole } from '../../lib/auth.js';
import { getStoredPlan, listPlanHistory, readFilePlan } from '../../lib/plans.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Card } from '../../components/Card.js';
import { DataTable } from '../../components/DataTable.js';
import { PlanEditor } from '../../components/PlanEditor.js';
import { savePlanAction } from './actions.js';

export const dynamic = 'force-dynamic';

export default async function PlanPage() {
  const projectId = await currentProjectId();
  const role = await currentRole();
  const [stored, history, file] = await Promise.all([getStoredPlan(projectId), listPlanHistory(projectId), readFilePlan(projectId)]);
  const source = stored
    ? `Saved here by ${stored.updated_by} on ${new Date(stored.updated_at).toISOString().slice(0, 16).replace('T', ' ')} UTC. It replaces the file plan.`
    : file
      ? `No plan saved here yet; the services use the file ${file.path}. Saving creates this project's own plan.`
      : 'No plan saved here and no file plan readable by the dashboard.';
  return (
    <>
      <PageHeader title="Tracking plan" description={`Events, required fields, reconciliation, monitoring and webhooks for this project. ${source}`} />
      <Card>
        <PlanEditor initial={stored?.yaml ?? file?.yaml ?? ''} canEdit={hasRole(role, 'editor')} action={savePlanAction} />
      </Card>
      <h2 style={{ fontSize: 16, margin: '24px 0 8px' }}>Recent saves</h2>
      <DataTable
        emptyLabel="Never saved from the dashboard."
        columns={[{ key: 'when', label: 'Saved (UTC)' }, { key: 'who', label: 'By' }]}
        rows={history.map((h) => ({ key: h.id, cells: [new Date(h.saved_at).toISOString().slice(0, 16).replace('T', ' '), h.saved_by] }))}
      />
    </>
  );
}
