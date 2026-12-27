// End-to-end check of the setup features against a real Postgres, as the non-privileged app role:
// dashboard-saved plan picked up by the collector without restart, expected-destination alert,
// Slack alert to a local HTTP server, install status, and isolation between two stores.
// Needs an EMPTY database with db/init applied and the app role. Run from apps/worker:
//   SETUP_DATABASE_URL=postgres://<owner>@host/db DATABASE_URL=postgres://signaldoctor_app:<pw>@host/db \
//   WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true SLACK_ALLOW_ANY_HOST=true \
//   node_modules/.bin/tsx ../../scripts/e2e-setup-features.mts
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';

const R = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const pg = (await import(`${R}/apps/worker/node_modules/pg/lib/index.js`)).default;
const { buildServer } = await import(`${R}/apps/collector/src/server.ts`);
const { lookupResolver } = await import(`${R}/apps/collector/src/tenancy.ts`);
const cdb = await import(`${R}/apps/collector/src/projects-db.ts`);
const { createLivePlans, EMPTY_PLAN } = await import(`${R}/packages/tracking-plan/src/index.ts`);
const { processEvent } = await import(`${R}/apps/worker/src/process.ts`);
const { pgStore } = await import(`${R}/apps/worker/src/db.ts`);
const { runDestinationEvaluation } = await import(`${R}/apps/worker/src/expected/evaluate.ts`);
const { runNotifications } = await import(`${R}/apps/worker/src/alerts/notify.ts`);
const plans = await import(`${R}/apps/dashboard/src/lib/plans.ts`);
const alerts = await import(`${R}/apps/dashboard/src/lib/alerts.ts`);
const install = await import(`${R}/apps/dashboard/src/lib/install.ts`);

const setup = new pg.Pool({ connectionString: process.env.SETUP_DATABASE_URL });
const results: [string, boolean][] = [];
const check = (n: string, ok: boolean) => results.push([n, ok]);

const creds: Record<string, { pub: string; woo: string }> = {};
for (const id of ['loja_a', 'loja_b']) {
  const out = execFileSync('node', [`${R}/scripts/new-project.mjs`, id, id, 'nuvemshop'], { env: process.env }).toString();
  creds[id] = { pub: /public token[^:]*: (\S+)/.exec(out)![1], woo: /webhook secret for nuvemshop[^:]*\): (\S+)/.exec(out)![1] };
  for (const s of out.split('\n').filter((l) => l.startsWith('INSERT'))) await setup.query(s);
}

// 1. Plan saved in the dashboard (as an editor would), then picked up by the collector.
const planYaml = `events:
  purchase_completed:
    required: [order_id, value, currency]
    expected_destinations: { destinations: [ga4, meta], max_missing_rate: 0.3, min_events: 20 }
webhooks:
  nuvemshop:
    secret_env: WEBHOOK_SECRET_NUVEMSHOP
    event_name: purchase_completed
    map: { order_id: id, value: total, currency: currency }
`;
check('dashboard refuses a plan pointing a secret at another env var',
  !(await plans.saveStoredPlan('loja_a', planYaml.replace('WEBHOOK_SECRET_NUVEMSHOP', 'DATABASE_URL'), 'ana')).ok);
check('dashboard saves a valid plan for loja_a', (await plans.saveStoredPlan('loja_a', planYaml, 'ana')).ok);
check('loja_b cannot see loja_a plan', (await plans.getStoredPlan('loja_b')) === null);
check('plan history records the save', (await plans.listPlanHistory('loja_a')).length === 1 && (await plans.listPlanHistory('loja_b')).length === 0);

const live = createLivePlans({ fromFiles: () => EMPTY_PLAN, listProjects: cdb.listActiveProjectIds, fetchYaml: cdb.fetchStoredPlan });
const app = buildServer({ enqueue: async (j: any) => { await processEvent(j, pgStore, live.planFor(j.projectId)); }, multi: {
  resolve: lookupResolver(cdb.lookupProjectByTokenHash), resolveBackend: lookupResolver(cdb.lookupProjectByBackendTokenHash),
  planFor: live.planFor, secretFor: cdb.lookupWebhookSecret } });
const hook = (p: string, secret: string) => app.inject({ method: 'POST', url: `/ingest/${p}/webhook/nuvemshop`,
  headers: { 'x-signaldoctor-secret': secret }, payload: { id: 9001, total: '50.00', currency: 'BRL' } });
check('before refresh, the new source is unknown to the collector', (await hook('loja_a', creds.loja_a.woo)).statusCode === 401);
await live.refresh();
check('after refresh, the dashboard-saved source accepts loja_a webhooks', (await hook('loja_a', creds.loja_a.woo)).statusCode === 202);
check('loja_b still has no such source', (await hook('loja_b', creds.loja_b.woo)).statusCode === 401);

// 2. Expected destinations: 25 browser purchases in a past hour, GA4 seen on only 5.
const pastHour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 2 * 3_600_000).toISOString();
for (let i = 0; i < 25; i++) {
  const destination = i < 5 ? ['ga4', 'meta'] : ['meta'];
  await processEvent({ projectId: 'loja_a', receivedAt: pastHour, event: { event_name: 'purchase_completed', event_type: 'conversion',
    timestamp: pastHour, order_id: `d${i}`, value: 10, currency: 'BRL', source: 'browser', destination } as any }, pgStore, live.planFor('loja_a'));
}
const de = await runDestinationEvaluation('loja_a', pgStore, live.planFor('loja_a'), new Date().toISOString());
const missing = (await setup.query(`SELECT evidence FROM incidents WHERE project_id='loja_a' AND check_name='destination_missing'`)).rows;
check('destination_missing raised once, for ga4 only (5 of 25)', de.flagged === 1 && missing.length === 1 && missing[0].evidence.destination === 'ga4' && missing[0].evidence.seen === 5);
check('no destination alert in loja_b', (await setup.query(`SELECT count(*)::int n FROM incidents WHERE project_id='loja_b' AND check_name='destination_missing'`)).rows[0].n === 0);

// 3. Slack: local server stands in for hooks.slack.com.
const received: string[] = [];
const srv = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { received.push(b); res.end('ok'); }); });
await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
const hookUrl = `http://127.0.0.1:${(srv.address() as any).port}/services/T/B/local`;
check('alerts refuse to turn on without a webhook', !(await alerts.saveAlertSettings('loja_a', { webhookUrl: '', minSeverity: 'high', enabled: true }, 'ana')).ok);
check('admin saves the webhook and turns alerts on', (await alerts.saveAlertSettings('loja_a', { webhookUrl: hookUrl, minSeverity: 'high', enabled: true }, 'ana')).ok);
const stored = (await setup.query(`SELECT slack_webhook_encrypted, slack_webhook_hint FROM project_alert_settings WHERE project_id='loja_a'`)).rows[0];
check('webhook stored encrypted, only its last 4 characters readable', !stored.slack_webhook_encrypted.includes('127.0.0.1') && stored.slack_webhook_hint === 'ocal');
check('test message reaches the webhook', (await alerts.sendTestAlert('loja_a')).ok && received.length === 1);
const n1 = await runNotifications('loja_a', pgStore, {});
check('incidents from before alerts were on are not sent', n1.sent === 0);
await processEvent({ projectId: 'loja_a', receivedAt: new Date().toISOString(), event: { event_name: 'purchase_completed', event_type: 'conversion',
  timestamp: new Date().toISOString(), source: 'browser' } as any }, pgStore, live.planFor('loja_a')); // missing required fields
await pgStore.insertVolumeIncident({ projectId: 'loja_a', checkName: 'reconcile_orphan_backend', severity: 'critical', title: 'Registro sem evento de browser: x1', evidence: {} });
const n2 = await runNotifications('loja_a', pgStore, {});
const n3 = await runNotifications('loja_a', pgStore, {});
check('new incidents at or above high are sent once, in one message', n2.sent >= 1 && n3.sent === 0 && received.length === 2);
check('Slack message names the store and the incident', received[1].includes('loja_a') && received[1].includes('Registro sem evento de browser: x1'));
check('loja_b sends nothing (no settings)', (await runNotifications('loja_b', pgStore, {})).sent === 0 && received.length === 2);
srv.close();

// 4. Install status as the dashboard computes it.
const st = await install.getInstallStatus('loja_a');
check('install status sees browser and webhook arrivals for loja_a', st.browser.last24h > 0 && st.backend.last24h > 0);
const stB = await install.getInstallStatus('loja_b');
check('install status for loja_b counts only its own events', stB.browser.last24h === 0 && stB.backend.last24h === 0);
check('install page shows each store its own public token', (await install.getPublicToken('loja_a')) === creds.loja_a.pub && (await install.getPublicToken('loja_b')) === creds.loja_b.pub);

for (const [n, ok] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`);
console.log(`${results.filter((r) => r[1]).length}/${results.length} passed`);
await setup.end();
process.exit(results.every((r) => r[1]) ? 0 : 1);
