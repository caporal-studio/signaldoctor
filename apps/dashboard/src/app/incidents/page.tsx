import { listIncidents, formatIncidentTitle } from '../../lib/queries.js';
import { currentProjectId } from '../../lib/tenant.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Card } from '../../components/Card.js';
import { StatusPill } from '../../components/StatusPill.js';
import { pillKindForSeverity } from '../../lib/pill.js';

export const dynamic = 'force-dynamic';

export default async function IncidentsPage() {
  const incidents = await listIncidents(await currentProjectId());
  return (
    <>
      <PageHeader title="Incident Inbox" description="Every detected break, with its evidence and severity." />
      {incidents.length === 0 && <p style={{ color: 'var(--fg-mute)' }}>No incidents yet.</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {incidents.map((i) => (
          <Card key={i.id}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <StatusPill kind={pillKindForSeverity(i.severity)}>{i.severity}</StatusPill>
              <strong>{formatIncidentTitle(i)}</strong>
            </div>
            <div style={{ color: 'var(--fg-mute)', fontSize: 13, margin: '6px 0 10px' }}>
              {i.check_name} · {i.status} · {new Date(i.last_seen).toLocaleString()}
            </div>
            <pre style={{ background: 'var(--panel-2)', border: '1px solid var(--line)', borderRadius: 8, padding: 12, overflowX: 'auto', fontFamily: 'var(--mono)', fontSize: 12.5, margin: 0 }}>
              {JSON.stringify(i.evidence, null, 2)}
            </pre>
          </Card>
        ))}
      </div>
    </>
  );
}
