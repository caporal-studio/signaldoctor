import { currentProjectId, currentRole } from '../../lib/tenant.js';
import { hasRole } from '../../lib/auth.js';
import { getAlertView } from '../../lib/alerts.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Card } from '../../components/Card.js';
import { AlertsForm } from '../../components/AlertsForm.js';
import { saveAlertsAction } from './actions.js';

export const dynamic = 'force-dynamic';

export default async function AlertsPage() {
  const projectId = await currentProjectId();
  const [view, role] = await Promise.all([getAlertView(projectId), currentRole()]);
  return (
    <>
      <PageHeader title="Alerts" description="Send new incidents to a Slack channel through an incoming webhook. Each incident is sent once; turning alerts on starts from that moment. The webhook address is stored encrypted and never shown again." />
      <Card>
        <AlertsForm view={view} canEdit={hasRole(role, 'admin')} action={saveAlertsAction} />
        {view.updatedAt ? <p style={{ color: 'var(--fg-mute)' }}>Last changed by {view.updatedBy} on {view.updatedAt.slice(0, 16).replace('T', ' ')} UTC.</p> : null}
      </Card>
    </>
  );
}
