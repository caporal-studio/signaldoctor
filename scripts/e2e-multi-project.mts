// End-to-end check against a real, EMPTY Postgres with db/init applied: collector in
// multi-project mode with the real database lookups -> worker with the real pgStore.
// Tokens and secrets are generated here and never printed. Run from apps/worker:
//   SETUP_DATABASE_URL=postgres://<owner>... DATABASE_URL=postgres://signaldoctor_app:... WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true \
//     node_modules/.bin/tsx ../../scripts/e2e-multi-project.mts
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
const R = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const pg = (await import(`${R}/apps/worker/node_modules/pg/lib/index.js`)).default;

const { buildServer } = await import(`${R}/apps/collector/src/server.ts`);
const { lookupResolver } = await import(`${R}/apps/collector/src/tenancy.ts`);
const db = await import(`${R}/apps/collector/src/projects-db.ts`);
const { processEvent } = await import(`${R}/apps/worker/src/process.ts`);
const { pgStore, listActiveProjects } = await import(`${R}/apps/worker/src/db.ts`);
const { runSweep } = await import(`${R}/apps/worker/src/reconcile/sweep.ts`);

// The app runs with DATABASE_URL. Setup and verification use SETUP_DATABASE_URL (the owner),
// because the app role cannot write credentials and, under row-level security, cannot see rows
// outside a scoped transaction.
const pool = new pg.Pool({ connectionString: process.env.SETUP_DATABASE_URL ?? process.env.DATABASE_URL });
const appPool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const results: [string, boolean][] = [];
const check = (name: string, ok: boolean) => results.push([name, ok]);

function createProject(id: string) {
  const out = execFileSync('node', [`${R}/scripts/new-project.mjs`, id, `Loja ${id}`, 'woocommerce:hmac'], { env: process.env }).toString();
  const pub = /public token[^:]*: (\S+)/.exec(out)![1];
  const backend = /backend token[^:]*: (\S+)/.exec(out)![1];
  const woo = /webhook secret for woocommerce[^:]*\): (\S+)/.exec(out)![1];
  const sql = out.split('\n').filter((l) => l.startsWith('INSERT'));
  return { pub, backend, woo, sql };
}

const A = createProject('loja_a');
const B = createProject('loja_b');
for (const s of [...A.sql, ...B.sql]) await pool.query(s);
const plan = {
  events: { purchase_completed: { required: ['order_id', 'value', 'currency'], window_minutes: 15,
    reconcile: { match_key: 'order_id', web_originated: true, compare: [{ field: 'value', mode: 'numeric', tolerance: 0.01 }] } } },
  webhooks: { woocommerce: { secret_env: 'UNUSED', event_name: 'purchase_completed',
    map: { order_id: 'id', value: 'total', currency: 'currency', status: 'status' },
    signature: { header: 'x-wc-webhook-signature', algorithm: 'hmac-sha256', encoding: 'base64' },
    accept_when: { path: 'status', in: ['processing', 'completed'] } } },
  privacy: { browser_fields: 'declared' },
};
const jobs: any[] = [];
const app = buildServer({ enqueue: async (j: any) => { jobs.push(j); }, multi: {
  resolve: lookupResolver(db.lookupProjectByTokenHash),
  resolveBackend: lookupResolver(db.lookupProjectByBackendTokenHash),
  planFor: () => plan, secretFor: db.lookupWebhookSecret } });

const ev = (order: string, extra: object = {}) => ({ event_name: 'purchase_completed', event_type: 'conversion',
  timestamp: '2026-12-27T10:00:00Z', order_id: order, value: 100, currency: 'BRL', ...extra });
const post = (token: string, body: object) => app.inject({ method: 'POST', url: '/events', headers: { authorization: `Bearer ${token}` }, payload: body });
const woo = (project: string, secret: string, body: object) => {
  const raw = JSON.stringify(body);
  return app.inject({ method: 'POST', url: `/ingest/${project}/webhook/woocommerce`,
    headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': createHmac('sha256', secret).update(raw).digest('base64') }, payload: raw });
};

check('public token A -> 202', (await post(A.pub, ev('a1', { cpf: '000' }))).statusCode === 202);
check('public token A claiming backend -> 403', (await post(A.pub, ev('a1', { source: 'backend' }))).statusCode === 403);
check('backend token A -> 202', (await post(A.backend, ev('a2'))).statusCode === 202);
check('backend token of A is not a public token of B', jobs.at(-1)?.projectId === 'loja_a');
check('Woo signed by A on A -> 202', (await woo('loja_a', A.woo, { id: 77, total: '100.00', currency: 'BRL', status: 'processing' })).statusCode === 202);
check('Woo signed by A on B -> 401', (await woo('loja_b', A.woo, { id: 77, total: '100.00', currency: 'BRL', status: 'processing' })).statusCode === 401);
check('Woo pending on A -> 200 ignored', (await woo('loja_a', A.woo, { id: 78, total: '10.00', currency: 'BRL', status: 'pending' })).statusCode === 200);
check('Woo types converted', jobs.some((j) => j.event.order_id === '77' && j.event.value === 100 && j.event.source === 'backend'));
check('public token B -> 202 tagged loja_b', (await post(B.pub, ev('b1'))).statusCode === 202 && jobs.at(-1).projectId === 'loja_b');

// Worker against the real database.
const t0 = Date.now();
for (const j of jobs) await processEvent({ ...j, receivedAt: new Date(t0).toISOString() }, pgStore, plan);
const q = async (sql: string, p: unknown[]) => (await pool.query(sql, p)).rows;
check('no duplicate incident from the first batch',
  (await q(`select count(*)::int n from incidents where project_id='loja_a' and check_name='duplicate_event'`, []))[0].n === 0);
check('undeclared browser field (cpf) not stored',
  (await q(`select count(*)::int n from events where project_id='loja_a' and payload ? 'cpf'`, []))[0].n === 0);
// Browser purchase and backend confirmation of the same order 200 ms apart: not a duplicate.
await processEvent({ projectId: 'loja_a', event: { ...ev('a9'), source: 'browser' }, receivedAt: new Date(t0 + 5000).toISOString() }, pgStore, plan);
await processEvent({ projectId: 'loja_a', event: { ...ev('a9'), source: 'backend' }, receivedAt: new Date(t0 + 5200).toISOString() }, pgStore, plan);
check('browser + backend of order a9, 200 ms apart, are not a duplicate',
  (await q(`select count(*)::int n from incidents where project_id='loja_a' and check_name='duplicate_event'`, []))[0].n === 0);
check('order a9 reconciled as matched',
  (await q(`select status from reconciliations where project_id='loja_a' and order_id='a9'`, []))[0]?.status === 'matched');
// A genuine resend from the same source within 1s is still a duplicate.
const resend = { projectId: 'loja_b', event: { ...ev('b1'), source: 'browser' }, receivedAt: new Date(t0 + 300).toISOString() };
await processEvent(resend, pgStore, plan);
check('same-source resend within 1s is a duplicate',
  (await q(`select count(*)::int n from incidents where project_id='loja_b' and check_name='duplicate_event'`, []))[0].n === 1);
// Late browser: backend order 77 has no browser side; sweep after the window flags it; then the browser arrives.
await runSweep('loja_a', pgStore, plan, new Date(t0 + 61 * 60_000).toISOString());
check('orphan raised for order 77 after the window',
  (await q(`select count(*)::int n from incidents where project_id='loja_a' and check_name='reconcile_orphan_backend' and evidence->>'match_key'='77' and status='open'`, []))[0].n === 1);
await processEvent({ projectId: 'loja_a', event: { ...ev('77'), source: 'browser' }, receivedAt: new Date(t0 + 62 * 60_000).toISOString() }, pgStore, plan);
check('late browser closes the orphan',
  (await q(`select status from incidents where project_id='loja_a' and check_name='reconcile_orphan_backend' and evidence->>'match_key'='77'`, []))[0]?.status === 'resolved');
check('late browser incident recorded',
  (await q(`select count(*)::int n from incidents where project_id='loja_a' and check_name='reconcile_late_browser'`, []))[0].n === 1);
// Worker isolation: B's sweep never touches A's rows, and the active project list has both.
await runSweep('loja_b', pgStore, plan, new Date(t0 + 61 * 60_000).toISOString());
check('B sweep raised nothing about A orders',
  (await q(`select count(*)::int n from incidents where project_id='loja_b' and evidence->>'match_key' in ('a1','a2','77')`, []))[0].n === 0);
check('A rows carry only loja_a',
  (await q(`select count(*)::int n from events where order_id in ('a1','a2','77') and project_id<>'loja_a'`, []))[0].n === 0);
const active = await listActiveProjects();
check('worker lists both active projects', active.includes('loja_a') && active.includes('loja_b'));

// Row-level security, checked as the app role (only meaningful when DATABASE_URL is a
// non-privileged role; reported as skipped otherwise).
const role = (await appPool.query(`SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`)).rows[0];
if (role?.bypass) {
  console.log('SKIP  row-level security checks: DATABASE_URL role bypasses RLS');
} else {
  const c = await appPool.connect();
  check('RLS: unscoped app query sees no events', (await c.query(`SELECT count(*)::int n FROM events`)).rows[0].n === 0);
  await c.query('BEGIN');
  await c.query(`SELECT set_config('app.project_id', 'loja_a', true)`);
  check('RLS: scoped to A, a query for B rows returns nothing',
    (await c.query(`SELECT count(*)::int n FROM events WHERE project_id = 'loja_b'`)).rows[0].n === 0);
  check('RLS: scoped to A, A rows are visible', (await c.query(`SELECT count(*)::int n FROM events`)).rows[0].n > 0);
  let blocked = false;
  try {
    await c.query(`INSERT INTO incidents (project_id, check_name, severity, title) VALUES ('loja_b', 'x', 'low', 'x')`);
  } catch { blocked = true; }
  check('RLS: scoped to A, writing a B row is refused', blocked);
  await c.query('ROLLBACK');
  let credsBlocked = false;
  try { await c.query(`UPDATE projects SET active = false WHERE id = 'loja_b'`); } catch { credsBlocked = true; }
  check('app role cannot change credentials (projects is read-only)', credsBlocked);
  c.release();
}

for (const [n, ok] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`);
console.log(`${results.filter((r) => r[1]).length}/${results.length} passed`);
await pool.end();
await appPool.end();
process.exit(results.every((r) => r[1]) ? 0 : 1);
