import { parseTrackingPlan, type TrackingPlan } from '@signaldoctor/tracking-plan';
import { currentProjectId } from '../../lib/tenant.js';
import { getStoredPlan, readFilePlan } from '../../lib/plans.js';
import { getPublicToken, getInstallStatus, headSnippet, purchaseSnippet, collectorUrl, type SourceStatus } from '../../lib/install.js';
import { PageHeader } from '../../components/PageHeader.js';
import { Card } from '../../components/Card.js';
import { StatusPill } from '../../components/StatusPill.js';

export const dynamic = 'force-dynamic';

const fmt = (iso: string | null) => (iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : 'never');

function Check({ label, status, hint }: { label: string; status: SourceStatus; hint: string }) {
  const ok = status.last24h > 0;
  return (
    <li style={{ display: 'flex', gap: 12, alignItems: 'baseline', margin: '8px 0' }}>
      <StatusPill kind={ok ? 'ok' : 'warning'}>{ok ? 'Receiving' : 'Waiting'}</StatusPill>
      <span><strong>{label}:</strong> {status.last24h} in the last 24 h, last {fmt(status.last)}.{ok ? '' : ` ${hint}`}</span>
    </li>
  );
}

export default async function InstallPage() {
  const projectId = await currentProjectId();
  const [token, status, stored, file] = await Promise.all([
    getPublicToken(projectId), getInstallStatus(projectId), getStoredPlan(projectId), readFilePlan(projectId),
  ]);
  const text = stored?.yaml ?? file?.yaml;
  const parsed = text ? parseTrackingPlan(text) : null;
  const plan: TrackingPlan | null = parsed?.ok ? parsed.plan : null;
  const reconciled = plan ? Object.entries(plan.events).filter(([, e]) => e.reconcile).map(([n]) => n) : [];
  const url = collectorUrl();
  const multi = process.env.MULTI_PROJECT === 'true';
  const pre = { fontFamily: 'var(--mono)', fontSize: 13, whiteSpace: 'pre-wrap' as const, overflowX: 'auto' as const, margin: '8px 0 0' };
  return (
    <>
      <PageHeader title="Install" description="Paste one snippet in the site's <head>, send the purchase from the order confirmation page, point the store's order webhook here, then check that both sides arrive." />
      <Card>
        <h2 style={{ fontSize: 16, margin: 0 }}>1. In the &lt;head&gt; of every page</h2>
        {url && token ? <pre style={pre}>{headSnippet(url, token)}</pre> : (
          <p>{!url ? 'Set COLLECTOR_PUBLIC_URL (e.g. https://track.example.com) for the dashboard to show the snippet. ' : ''}
            {!token ? 'This project has no public token stored; create it with scripts/new-project.mjs.' : ''}</p>
        )}
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <h2 style={{ fontSize: 16, margin: 0 }}>2. On the order confirmation page (or a GTM tag on it)</h2>
        <pre style={pre}>{purchaseSnippet(reconciled[0] ?? 'purchase_completed')}</pre>
        <p style={{ color: 'var(--fg-mute)' }}>Replace the {'{{…}}'} values with your platform&apos;s order id and total. The SDK adds UTMs and click ids from the URL and records which analytics tools the page reached.</p>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <h2 style={{ fontSize: 16, margin: 0 }}>3. The store&apos;s order webhook</h2>
        {plan && Object.keys(plan.webhooks).length > 0 ? (
          <ul>
            {Object.entries(plan.webhooks).map(([source, spec]) => (
              <li key={source} style={{ margin: '6px 0' }}>
                <code>{`${url ?? '<collector>'}${multi ? `/ingest/${projectId}/webhook/${source}` : `/ingest/webhook/${source}`}`}</code>
                {' '}{spec.signature ? `signed by the platform (${spec.signature.header}); paste the secret into the webhook's Secret field.` : 'with the secret in the x-signaldoctor-secret header.'}
                {spec.accept_when ? ` Only ${spec.accept_when.path} in [${spec.accept_when.in.join(', ')}] counts.` : ''}
              </li>
            ))}
          </ul>
        ) : <p>No webhook source in this project&apos;s tracking plan yet. Add one on the Tracking plan page.</p>}
        <p style={{ color: 'var(--fg-mute)' }}>Webhook secrets are shown once, when the project is created, and are not stored in readable form.</p>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <h2 style={{ fontSize: 16, margin: 0 }}>4. Check</h2>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          <Check label="Browser events" status={status.browser} hint="Open the site with the snippet and place a test order." />
          <Check label="Store webhook" status={status.backend} hint="Trigger the platform's test delivery or place a test order." />
          <li style={{ margin: '8px 0' }}>
            <StatusPill kind={status.matched24h > 0 ? 'ok' : 'warning'}>{status.matched24h > 0 ? 'Pairing' : 'Not yet'}</StatusPill>{' '}
            <span><strong>Orders paired with their browser event:</strong> {status.matched24h} in the last 24 h; {status.orphans24h} without a browser event.</span>
          </li>
        </ul>
        <p style={{ color: 'var(--fg-mute)' }}>Reload this page to check again.</p>
      </Card>
    </>
  );
}
