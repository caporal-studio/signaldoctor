// Synthetic detection gate (criterion agreed with Dory in the operations panel, 27/12/2026):
// 1,000 paid orders, 500 per store; per store 25 with no browser event (absent), 25 with the
// browser event delayed inside the window, 450 complete. Pass when, after the window:
//   - at least 48/50 absent orders are flagged (reconcile_orphan_backend);
//   - at most 9 false alarms among the 950 non-absent orders (<= 1%);
//   - no absence alert before the window has elapsed;
//   - zero leakage between stores, with identical order ids in both and tampered credentials.
// "Detected" means SignalDoctor observed no browser event for a paid backend order. It says
// nothing about attribution loss or processing inside GA4/Meta.
//
// Real time, real Postgres, real collector and worker code; no network beyond localhost.
// Needs an EMPTY database with db/init applied and the signaldoctor_app role, and the shared
// packages built first (pnpm --filter @signaldoctor/schema --filter @signaldoctor/tracking-plan build).
// Run from apps/worker:
//   SETUP_DATABASE_URL=postgres://<owner>@host/db DATABASE_URL=postgres://signaldoctor_app:<pw>@host/db \
//   WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true GATE_SEED=20261227 \
//   GATE_REPORT=/path/report.md node_modules/.bin/tsx ../../scripts/gate-synthetic.mts
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const R = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const pg = (await import(`${R}/apps/worker/node_modules/pg/lib/index.js`)).default;
const { buildServer } = await import(`${R}/apps/collector/src/server.ts`);
const { lookupResolver } = await import(`${R}/apps/collector/src/tenancy.ts`);
const db = await import(`${R}/apps/collector/src/projects-db.ts`);
const { processEvent } = await import(`${R}/apps/worker/src/process.ts`);
const { pgStore } = await import(`${R}/apps/worker/src/db.ts`);
const { runSweep } = await import(`${R}/apps/worker/src/reconcile/sweep.ts`);
const dash = await import(`${R}/apps/dashboard/src/lib/queries.ts`);

const SEED = Number(process.env.GATE_SEED ?? 20261227);
const ORDERS_PER_STORE = 500;
const ABSENT_PER_STORE = 25;
const DELAYED_PER_STORE = 25;
const WINDOW_MINUTES = 2;
const MIN_DELAY_S = 20;
const STORES = ['loja_a', 'loja_b'] as const;

// mulberry32: small deterministic PRNG so the same seed gives the same orders.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(SEED);
const shuffle = <T,>(xs: T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const setup = new pg.Pool({ connectionString: process.env.SETUP_DATABASE_URL });
const app = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const role = (await app.query(`SELECT rolsuper OR rolbypassrls AS bypass, current_user AS u FROM pg_roles WHERE rolname = current_user`)).rows[0];
if (role.bypass) throw new Error('DATABASE_URL must be the non-privileged app role so row-level security applies');

// Stores and credentials (generated here, never printed).
type Creds = { pub: string; backend: string; woo: string };
const creds: Record<string, Creds> = {};
for (const id of STORES) {
  const out = execFileSync('node', [`${R}/scripts/new-project.mjs`, id, `Loja ${id}`, 'woocommerce:hmac'], { env: process.env }).toString();
  creds[id] = {
    pub: /public token[^:]*: (\S+)/.exec(out)![1],
    backend: /backend token[^:]*: (\S+)/.exec(out)![1],
    woo: /webhook secret for woocommerce[^:]*\): (\S+)/.exec(out)![1],
  };
  for (const s of out.split('\n').filter((l) => l.startsWith('INSERT'))) await setup.query(s);
  await setup.query(`UPDATE project_settings SET reconciliation_window_minutes = $2 WHERE project_id = $1`, [id, WINDOW_MINUTES]);
}

const plan = {
  events: { purchase_completed: { required: ['order_id', 'value', 'currency'], window_minutes: 15,
    reconcile: { match_key: 'order_id', web_originated: true, compare: [{ field: 'value', mode: 'numeric', tolerance: 0.01 }, { field: 'currency', mode: 'normalized' }] } } },
  webhooks: { woocommerce: { secret_env: 'UNUSED', event_name: 'purchase_completed',
    map: { order_id: 'id', value: 'total', currency: 'currency', status: 'status' },
    signature: { header: 'x-wc-webhook-signature', algorithm: 'hmac-sha256', encoding: 'base64' },
    accept_when: { path: 'status', in: ['processing', 'completed'] } } },
  privacy: { browser_fields: 'declared' },
};
const collector = buildServer({ enqueue: async (j: any) => { await processEvent(j, pgStore, plan); }, multi: {
  resolve: lookupResolver(db.lookupProjectByTokenHash), resolveBackend: lookupResolver(db.lookupProjectByBackendTokenHash),
  planFor: () => plan, secretFor: db.lookupWebhookSecret } });

// Same order ids in both stores (1001..1500); absent and delayed sets drawn per store.
type Kind = 'absent' | 'delayed' | 'complete';
const orders: Record<string, { id: string; value: string; kind: Kind; browserFirst: boolean }[]> = {};
for (const s of STORES) {
  const ids = shuffle(Array.from({ length: ORDERS_PER_STORE }, (_, i) => String(1001 + i)));
  const kinds = new Map<string, Kind>();
  ids.forEach((id, i) => kinds.set(id, i < ABSENT_PER_STORE ? 'absent' : i < ABSENT_PER_STORE + DELAYED_PER_STORE ? 'delayed' : 'complete'));
  orders[s] = Array.from({ length: ORDERS_PER_STORE }, (_, i) => {
    const id = String(1001 + i);
    return { id, value: (10 + Math.floor(rand() * 99000) / 100).toFixed(2), kind: kinds.get(id)!, browserFirst: rand() < 0.5 };
  });
}

const status = (r: { statusCode: number }, expected: number, what: string) => {
  if (r.statusCode !== expected) throw new Error(`${what}: expected ${expected}, got ${r.statusCode}`);
};
const browser = (s: string, o: { id: string; value: string }) => collector.inject({ method: 'POST', url: '/events',
  headers: { authorization: `Bearer ${creds[s].pub}` },
  payload: { event_name: 'purchase_completed', event_type: 'conversion', timestamp: new Date().toISOString(),
    order_id: o.id, value: Number(o.value), currency: 'BRL', email_hash: 'x', cpf: '000.000.000-00' } });
const woo = (s: string, o: { id: string; value: string }, secret = creds[s].woo) => {
  const raw = JSON.stringify({ id: Number(o.id), total: o.value, currency: 'BRL', status: 'processing', billing: { email: 'c@x.com' } });
  return collector.inject({ method: 'POST', url: `/ingest/${s}/webhook/woocommerce`,
    headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': createHmac('sha256', secret).update(raw).digest('base64') }, payload: raw });
};

// Phase 1: every backend order, plus the browser event of complete orders (either order of arrival).
const t0 = Date.now();
const backendAt = new Map<string, number>();
for (let i = 0; i < ORDERS_PER_STORE; i++) {
  for (const s of STORES) {
    const o = orders[s][i];
    if (o.kind === 'complete' && o.browserFirst) status(await browser(s, o), 202, 'browser');
    status(await woo(s, o), 202, 'woo');
    backendAt.set(`${s}:${o.id}`, Date.now());
    if (o.kind === 'complete' && !o.browserFirst) status(await browser(s, o), 202, 'browser');
  }
}
const phase1Ms = Date.now() - t0;
if (phase1Ms > (WINDOW_MINUTES * 60 - MIN_DELAY_S - 15) * 1000) throw new Error(`phase 1 took ${phase1Ms} ms: too slow for the window, results would be invalid`);

// Sweep before the window: must raise nothing.
for (const s of STORES) await runSweep(s, pgStore, plan, new Date().toISOString());
const orphanBeforeWindow = (await setup.query(`SELECT count(*)::int n FROM incidents WHERE check_name = 'reconcile_orphan_backend'`)).rows[0].n;

// Phase 2: delayed browser events, at least MIN_DELAY_S after their backend, inside the window.
await sleep(Math.max(0, Math.max(...backendAt.values()) + MIN_DELAY_S * 1000 - Date.now()));
const delays: number[] = [];
for (const s of STORES) for (const o of orders[s].filter((x) => x.kind === 'delayed')) {
  status(await browser(s, o), 202, 'delayed browser');
  delays.push((Date.now() - backendAt.get(`${s}:${o.id}`)!) / 1000);
}

// Tampering (must all be refused or stay in the sender's own store).
const tamper: [string, boolean][] = [];
const probe = { id: '1001', value: '1.00' };
tamper.push(['webhook signed with A secret on B URL -> 401', (await woo('loja_b', probe, creds.loja_a.woo)).statusCode === 401]);
tamper.push(['webhook with random secret -> 401', (await woo('loja_a', probe, randomBytes(16).toString('hex'))).statusCode === 401]);
tamper.push(['webhook with shared-secret header instead of signature -> 401', (await collector.inject({ method: 'POST', url: '/ingest/loja_a/webhook/woocommerce',
  headers: { 'content-type': 'application/json', 'x-signaldoctor-secret': creds.loja_a.woo }, payload: JSON.stringify({ id: 1001, total: '1.00', currency: 'BRL', status: 'processing' }) })).statusCode === 401]);
tamper.push(['random bearer token -> 401', (await collector.inject({ method: 'POST', url: '/events', headers: { authorization: `Bearer ${randomBytes(24).toString('base64url')}` },
  payload: { event_name: 'purchase_completed', event_type: 'conversion', timestamp: new Date().toISOString(), order_id: '1001', value: 1, currency: 'BRL' } })).statusCode === 401]);
tamper.push(['public token claiming source=backend -> 403', (await collector.inject({ method: 'POST', url: '/events', headers: { authorization: `Bearer ${creds.loja_a.pub}` },
  payload: { event_name: 'purchase_completed', event_type: 'conversion', timestamp: new Date().toISOString(), order_id: '1001', value: 1, currency: 'BRL', source: 'backend' } })).statusCode === 403]);
tamper.push(['B backend token cannot reach A (event lands in B only)', await (async () => {
  const r = await collector.inject({ method: 'POST', url: '/events', headers: { authorization: `Bearer ${creds.loja_b.backend}`, 'x-sd-project': 'loja_a' },
    payload: { event_name: 'tamper_probe', event_type: 'probe', timestamp: new Date().toISOString(), project_id: 'loja_a' } });
  const rows = (await setup.query(`SELECT project_id FROM events WHERE event_name = 'tamper_probe'`)).rows;
  return r.statusCode === 202 && rows.length === 1 && rows[0].project_id === 'loja_b';
})()]);

// Wait until the window has elapsed for every backend order, then sweep.
const lastBackend = Math.max(...backendAt.values());
await sleep(Math.max(0, lastBackend + WINDOW_MINUTES * 60_000 + 3000 - Date.now()));
for (const s of STORES) await runSweep(s, pgStore, plan, new Date().toISOString());

// Scoring.
type Row = { store: string; tp: number; fp: number; fn: number; tn: number; otherIncidents: Record<string, number> };
const perStore: Row[] = [];
let earlyAlerts = 0;
for (const s of STORES) {
  const inc = (await setup.query(`SELECT check_name, evidence->>'match_key' AS k, first_seen FROM incidents WHERE project_id = $1`, [s])).rows;
  const orphanKeys = new Set(inc.filter((r: any) => r.check_name === 'reconcile_orphan_backend').map((r: any) => r.k));
  for (const r of inc.filter((x: any) => x.check_name === 'reconcile_orphan_backend')) {
    const at = backendAt.get(`${s}:${r.k}`);
    if (at !== undefined && new Date(r.first_seen).getTime() < at + WINDOW_MINUTES * 60_000) earlyAlerts++;
  }
  const row: Row = { store: s, tp: 0, fp: 0, fn: 0, tn: 0, otherIncidents: {} };
  for (const o of orders[s]) {
    const flagged = orphanKeys.has(o.id);
    if (o.kind === 'absent') flagged ? row.tp++ : row.fn++;
    else flagged ? row.fp++ : row.tn++;
  }
  for (const r of inc) if (r.check_name !== 'reconcile_orphan_backend') row.otherIncidents[r.check_name] = (row.otherIncidents[r.check_name] ?? 0) + 1;
  perStore.push(row);
}
const tot = perStore.reduce((a, r) => ({ tp: a.tp + r.tp, fp: a.fp + r.fp, fn: a.fn + r.fn, tn: a.tn + r.tn }), { tp: 0, fp: 0, fn: 0, tn: 0 });

// Leakage: what each store sees through the dashboard's own queries (row-level security on).
const leaks: [string, boolean][] = [];
for (const s of STORES) {
  const other = s === 'loja_a' ? 'loja_b' : 'loja_a';
  const seen = new Set((await dash.listIncidents(s)).filter((i: any) => i.check_name === 'reconcile_orphan_backend').map((i: any) => i.evidence.match_key));
  const own = new Set(orders[s].filter((o) => o.kind === 'absent').map((o) => o.id));
  const otherAbsent = orders[other].filter((o) => o.kind === 'absent' && !own.has(o.id)).map((o) => o.id);
  leaks.push([`${s}: dashboard orphans are exactly its own absent orders`, seen.size === own.size && [...own].every((k) => seen.has(k))]);
  leaks.push([`${s}: none of the other store's absent orders appear`, otherAbsent.every((k) => !seen.has(k))]);
  const recon = await dash.reconciliationSummary(s);
  leaks.push([`${s}: reconciliation counts only its own ${ORDERS_PER_STORE} orders`, recon.total === ORDERS_PER_STORE]);
}
leaks.push(['undeclared browser field (cpf) never stored', (await setup.query(`SELECT count(*)::int n FROM events WHERE payload ? 'cpf'`)).rows[0].n === 0]);
const appUnscoped = (await app.query(`SELECT count(*)::int n FROM events`)).rows[0].n;
leaks.push(['app role without a project scope sees no rows', appUnscoped === 0]);

const pass = {
  detection: tot.tp >= 48,
  falseAlarms: tot.fp <= 9,
  noEarlyAlerts: orphanBeforeWindow === 0 && earlyAlerts === 0,
  noLeakage: [...leaks, ...tamper].every(([, ok]) => ok),
  delaysValid: delays.every((d) => d >= MIN_DELAY_S && d < WINDOW_MINUTES * 60),
};
const ok = Object.values(pass).every(Boolean);
const commit = execFileSync('git', ['-C', R, 'rev-parse', '--short', 'HEAD']).toString().trim();
const dirty = execFileSync('git', ['-C', R, 'status', '--porcelain', '--', 'apps', 'packages', 'db']).toString().trim() !== '';

const lines = [
  `# Synthetic detection gate: ${ok ? 'PASSED' : 'FAILED'}`,
  '',
  `- Code: commit ${commit}${dirty ? ' (with uncommitted changes)' : ''}, seed ${SEED}, run ${new Date(t0).toISOString()}`,
  `- Setup: ${STORES.length} stores × ${ORDERS_PER_STORE} paid WooCommerce orders (HMAC-signed webhooks), order ids 1001–1500 in both stores; per store ${ABSENT_PER_STORE} absent, ${DELAYED_PER_STORE} delayed, ${ORDERS_PER_STORE - ABSENT_PER_STORE - DELAYED_PER_STORE} complete; reconciliation window ${WINDOW_MINUTES} min (shortened from 60 so the run takes minutes; the logic is the same)`,
  `- Database role during the run: ${role.u} (no superuser, no BYPASSRLS; row-level security on)`,
  `- Phase 1 ingestion: ${(phase1Ms / 1000).toFixed(1)} s; delayed browser events arrived ${Math.min(...delays).toFixed(1)}–${Math.max(...delays).toFixed(1)} s after their order`,
  '',
  '## Detection (absent browser event = positive)',
  '',
  '| Store | TP | FN | FP | TN | Other incidents |',
  '|---|---|---|---|---|---|',
  ...perStore.map((r) => `| ${r.store} | ${r.tp} | ${r.fn} | ${r.fp} | ${r.tn} | ${Object.entries(r.otherIncidents).map(([k, v]) => `${k}: ${v}`).join(', ') || 'none'} |`),
  `| total | ${tot.tp} | ${tot.fn} | ${tot.fp} | ${tot.tn} | |`,
  '',
  '## Criteria',
  '',
  `- ${pass.detection ? 'PASS' : 'FAIL'} absent orders detected after the window: ${tot.tp}/50 (need ≥ 48)`,
  `- ${pass.falseAlarms ? 'PASS' : 'FAIL'} false alarms among the 950 non-absent orders: ${tot.fp} (need ≤ 9)`,
  `- ${pass.noEarlyAlerts ? 'PASS' : 'FAIL'} absence alerts before the window: sweep before the window raised ${orphanBeforeWindow}, alerts timed before their window ${earlyAlerts} (need 0)`,
  `- ${pass.delaysValid ? 'PASS' : 'FAIL'} delayed events really delayed and inside the window (${MIN_DELAY_S} s ≤ delay < ${WINDOW_MINUTES * 60} s)`,
  `- ${pass.noLeakage ? 'PASS' : 'FAIL'} zero leakage between stores:`,
  ...[...tamper, ...leaks].map(([n, v]) => `  - ${v ? 'PASS' : 'FAIL'} ${n}`),
  '',
  'Scope: "detected" means SignalDoctor observed no browser event for a paid backend order within the window. It does not show attribution loss or processing inside GA4 or Meta.',
  '',
  '## Reproduce',
  '',
  '```bash',
  '# empty database with db/init applied, plus the app role (db/init/roles/app_role.sql)',
  'pnpm --filter @signaldoctor/schema --filter @signaldoctor/tracking-plan build',
  'cd apps/worker',
  `SETUP_DATABASE_URL=postgres://<owner>@<host>/<db> DATABASE_URL=postgres://signaldoctor_app:<pw>@<host>/<db> \\`,
  `WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true GATE_SEED=${SEED} \\`,
  '  node_modules/.bin/tsx ../../scripts/gate-synthetic.mts',
  '```',
];
const report = lines.join('\n') + '\n';
if (process.env.GATE_REPORT) writeFileSync(process.env.GATE_REPORT, report);
console.log(report);
await setup.end();
await app.end();
process.exit(ok ? 0 : 1);
