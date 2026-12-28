// End-to-end check of destination correlation (event first, complement after a short window)
// against a real Postgres, as the non-privileged app role. Requests go through the real collector
// (token in a text/plain body, resolved from the database); the jobs it queues are processed by the
// real worker code. Reception times are moved to a past hour so the hour can be evaluated.
// Needs an EMPTY database with db/init applied and the app role. Run from apps/worker:
//   SETUP_DATABASE_URL=postgres://<owner>@host/db DATABASE_URL=postgres://signaldoctor_app:<pw>@host/db \
//   WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true \
//   node_modules/.bin/tsx ../../scripts/e2e-destination-correlation.mts
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const R = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const pg = (await import(`${R}/apps/worker/node_modules/pg/lib/index.js`)).default;
const { buildServer } = await import(`${R}/apps/collector/src/server.ts`);
const { lookupResolver } = await import(`${R}/apps/collector/src/tenancy.ts`);
const cdb = await import(`${R}/apps/collector/src/projects-db.ts`);
const { parseTrackingPlan } = await import(`${R}/packages/tracking-plan/src/index.ts`);
const { processEvent } = await import(`${R}/apps/worker/src/process.ts`);
const { processComplement } = await import(`${R}/apps/worker/src/expected/complement.ts`);
const { pgStore } = await import(`${R}/apps/worker/src/db.ts`);
const { runDestinationEvaluation } = await import(`${R}/apps/worker/src/expected/evaluate.ts`);

const setup = new pg.Pool({ connectionString: process.env.SETUP_DATABASE_URL });
const app = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const results: [string, boolean][] = [];
const check = (n: string, ok: boolean) => results.push([n, ok]);

const creds: Record<string, { pub: string; backend: string }> = {};
for (const id of ['loja_a', 'loja_b']) {
  const out = execFileSync('node', [`${R}/scripts/new-project.mjs`, id, id, 'nuvemshop'], { env: process.env }).toString();
  creds[id] = { pub: /public token[^:]*: (\S+)/.exec(out)![1], backend: /backend token[^:]*: (\S+)/.exec(out)![1] };
  for (const s of out.split('\n').filter((l) => l.startsWith('INSERT'))) await setup.query(s);
}

const parsed = parseTrackingPlan(`events:
  purchase_completed:
    required: [order_id, value, currency]
    expected_destinations: { destinations: [ga4, meta], max_missing_rate: 0.3, min_events: 20 }
webhooks: {}
`);
if (!parsed.ok) throw new Error(parsed.error);
const plan = parsed.plan;
const queued: any[] = [];
const server = buildServer({
  enqueue: async (j: any) => { queued.push(j); },
  enqueueComplement: async (j: any) => { queued.push(j); },
  multi: {
    resolve: lookupResolver(cdb.lookupProjectByTokenHash),
    resolveBackend: lookupResolver(cdb.lookupProjectByBackendTokenHash),
    planFor: () => plan,
    secretFor: cdb.lookupWebhookSecret,
  },
});
const SHOP = { a: 'https://loja-a.example', b: 'https://loja-b.example' };
const post = (url: string, body: unknown, origin: string) => server.inject({
  method: 'POST', url, headers: { 'content-type': 'text/plain;charset=UTF-8', origin }, payload: JSON.stringify(body) });

// Reception time is set by the collector; move each job to `hour + offsetMs` before processing.
const hourA = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 3 * 3_600_000).toISOString();
const hourB = new Date(new Date(hourA).getTime() + 3_600_000).toISOString();
const shift = (j: any, hour: string, offsetMs: number) => ({ ...j, receivedAt: new Date(new Date(hour).getTime() + offsetMs).toISOString() });
const run = async (j: any) => (j.kind === 'complement' ? processComplement(j, pgStore) : processEvent(j, pgStore, plan));
const take = () => queued.shift();

async function purchase(store: 'a' | 'b', i: number, origin = SHOP[store]) {
  const id = randomUUID();
  const res = await post('/events', { token: creds[`loja_${store}`].pub, event_name: 'purchase_completed', event_type: 'conversion',
    timestamp: new Date().toISOString(), order_id: `${store}${i}`, value: 10, currency: 'BRL', event_id: id }, origin);
  return { id, status: res.statusCode, job: take() };
}
async function complement(store: 'a' | 'b', id: string, destinations: string[], ambiguous: string[] = [], partial = false, origin = SHOP[store]) {
  const res = await post('/events/complement', { token: creds[`loja_${store}`].pub, event_id: id, destinations, ambiguous, partial }, origin);
  return { status: res.statusCode, job: take() };
}

// --- Collector: the browser path as a simple request.
check('backend token in a text/plain body is refused (401)', (await post('/events', { token: creds.loja_a.backend,
  event_name: 'purchase_completed', event_type: 'conversion', timestamp: new Date().toISOString() }, SHOP.a)).statusCode === 401 && queued.length === 0);
check('event_id that is not a v4 UUID is refused (400)', (await post('/events', { token: creds.loja_a.pub,
  event_name: 'purchase_completed', event_type: 'conversion', timestamp: new Date().toISOString(), event_id: 'order-1' }, SHOP.a)).statusCode === 400);
check('complement with a backend token is refused (401)', (await post('/events/complement', { token: creds.loja_a.backend,
  event_id: randomUUID(), destinations: ['ga4'] }, SHOP.a)).statusCode === 401 && queued.length === 0);

// --- loja_a, hourA: 30 purchases. ga4 seen on all; meta seen on 10, ambiguous on 5, absent on 15.
//     Half the complements arrive before their base (out-of-order queue).
const ids: string[] = [];
for (let i = 0; i < 30; i++) {
  const p = await purchase('a', i);
  ids.push(p.id);
  const meta = i < 10 ? ['meta'] : [];
  const amb = i >= 10 && i < 15 ? ['meta'] : [];
  const c = await complement('a', p.id, ['ga4', ...meta], amb);
  const base = shift(p.job, hourA, 60_000 + i * 1_000);
  const comp = shift(c.job, hourA, 60_000 + i * 1_000 + 4_300);
  if (i % 2) { await run(comp); await run(base); } else { await run(base); await run(comp); }
}
const rowsA = (await setup.query(`SELECT state, count(*)::int n FROM destination_events WHERE project_id='loja_a' GROUP BY state`)).rows;
check('30 base events and 30 complements paired, in both orders', rowsA.length === 1 && rowsA[0].state === 'applied' && rowsA[0].n === 30);

// Duplicate complement for an event: ignored, counted only as extra.
const dup = await complement('a', ids[0], ['ga4', 'meta']);
const dupR = await run(shift(dup.job, hourA, 60_000 + 2_500));
const ev0 = (await setup.query(`SELECT observed, extra_complements FROM destination_events WHERE project_id='loja_a' AND event_id=$1`, [ids[0]])).rows[0];
check('second complement for the same event_id ignored (first one stands)', dupR.result === 'ignored:duplicate' && ev0.extra_complements === 1 && ev0.observed.join() === 'ga4,meta');

// Late complement (35 s after its base) and one from another site: both ignored.
const late = await purchase('a', 100);
await run(shift(late.job, hourA, 200_000));
const lateR = await run(shift((await complement('a', late.id, ['ga4', 'meta'])).job, hourA, 235_000)); // 35 s > 34 s
const foreign = await purchase('a', 101);
await run(shift(foreign.job, hourA, 201_000));
const forR = await run(shift((await complement('a', foreign.id, ['ga4', 'meta'], [], false, 'https://evil.example')).job, hourA, 203_000));
check('complement 35 s after its base is ignored as late', lateR.result === 'ignored:late');
check('complement from another Origin is ignored', forR.result === 'ignored:origin_mismatch');

// Replay of a base event (same event_id twice) is not counted again.
await run(shift(late.job, hourA, 205_000));
const corrA = (await setup.query(`SELECT total, correlated_total FROM destination_windows WHERE project_id='loja_a' AND hour_start=$1`, [hourA])).rows[0];
check('hour counts 32 correlated events and no legacy ones (replay not counted)', Number(corrA.correlated_total) === 32 && Number(corrA.total) === 0);

// Cross-project: loja_b sends a complement naming one of loja_a's event_ids.
const cross = await complement('b', ids[20], ['meta']);
const crossR = await run(shift(cross.job, hourA, 60_000 + 20_000 + 2_500));
const a20 = (await setup.query(`SELECT observed, extra_complements, state FROM destination_events WHERE project_id='loja_a' AND event_id=$1`, [ids[20]])).rows[0];
check('a complement from loja_b never changes loja_a\'s event with the same id', crossR.result === 'pending' && a20.observed.join() === 'ga4' && a20.extra_complements === 0);

// RLS: the app role scoped to loja_b sees none of loja_a's rows.
const c = await app.connect();
await c.query('BEGIN');
await c.query(`SELECT set_config('app.project_id', 'loja_b', true)`);
const seenByB = (await c.query(`SELECT count(*)::int n FROM destination_events WHERE project_id='loja_a'`)).rows[0].n;
let wrote = true;
try { await c.query(`INSERT INTO destination_events (project_id, event_id) VALUES ('loja_a', $1)`, [randomUUID()]); } catch { wrote = false; }
await c.query('ROLLBACK');
c.release();
check('row-level security: loja_b reads 0 of loja_a\'s rows and cannot write one', seenByB === 0 && !wrote);

// --- No alert before the hour has closed plus the margin.
const early = await runDestinationEvaluation('loja_a', pgStore, plan, new Date(new Date(hourA).getTime() + 3_600_000 + 10_000).toISOString());
check('no evaluation 10 s after the hour closes (complements may still arrive)', early.flagged === 0 &&
  (await setup.query(`SELECT evaluated FROM destination_windows WHERE project_id='loja_a' AND hour_start=$1`, [hourA])).rows[0].evaluated === false);

const de = await runDestinationEvaluation('loja_a', pgStore, plan, new Date().toISOString());
const incA = (await setup.query(`SELECT evidence FROM incidents WHERE project_id='loja_a' AND check_name='destination_missing'`)).rows;
const ev = incA[0]?.evidence ?? {};
// meta: 30 paired, 5 ambiguous → denominator 25, seen 10 → 60% missing. The late and foreign
// events have no applied complement, so they are outside the denominator: meta's coverage is
// 25/32, and 30 of 32 complements arrived.
check('destination_missing raised once, for meta only', de.flagged === 1 && incA.length === 1 && ev.destination === 'meta');
check('alert evidence: seen 10 of 25 eligible, 7 unknown of 32, coverage 0.7813, complements 0.9375',
  ev.seen === 10 && ev.denominator === 25 && ev.eligible === 25 && ev.unknown === 7 && ev.total === 32 &&
  ev.coverage === 0.7813 && ev.complements_received === 0.9375);

// --- loja_b, hourB: 25 purchases where ga4 is ambiguous on every one, meta observed on all.
for (let i = 0; i < 25; i++) {
  const p = await purchase('b', i);
  await run(shift(p.job, hourB, 60_000 + i * 1_000));
  await run(shift((await complement('b', p.id, ['meta'], ['ga4'])).job, hourB, 64_000 + i * 1_000));
}
// And 25 where the page closed early (partial) without ga4.
for (let i = 25; i < 50; i++) {
  const p = await purchase('b', i);
  await run(shift(p.job, hourB, 60_000 + i * 1_000));
  await run(shift((await complement('b', p.id, ['meta'], [], true)).job, hourB, 61_000 + i * 1_000));
}
const deB = await runDestinationEvaluation('loja_b', pgStore, plan, new Date().toISOString());
check('ambiguous and partial results are never counted as missing (no alert in loja_b)', deB.flagged === 0 &&
  (await setup.query(`SELECT count(*)::int n FROM incidents WHERE project_id='loja_b' AND check_name='destination_missing'`)).rows[0].n === 0);
check('the event body of a correlated event never feeds destinations',
  (await setup.query(`SELECT coalesce(sum(count),0)::int n FROM event_destinations WHERE project_id='loja_b' AND destination='ga4'`)).rows[0].n === 0);

// --- What is stored: only destination names, never a URL or the token.
const dump = JSON.stringify((await setup.query(`SELECT * FROM destination_events`)).rows);
check('stored rows hold no token and no URL', !dump.includes(creds.loja_a.pub) && !dump.includes(creds.loja_b.pub) && !/https?:\/\/[^"]*google|facebook\.com/.test(dump));

// --- Retention removes old rows, including complements whose base never came.
await pgStore.pruneEventDestinations('loja_a', 0);
check('retention prune removes loja_a rows', (await setup.query(`SELECT count(*)::int n FROM destination_events WHERE project_id='loja_a'`)).rows[0].n === 0);
check('retention for loja_a leaves loja_b rows alone', (await setup.query(`SELECT count(*)::int n FROM destination_events WHERE project_id='loja_b'`)).rows[0].n > 0);

for (const [n, ok] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`);
console.log(`${results.filter((r) => r[1]).length}/${results.length} passed`);
await setup.end(); await app.end(); await server.close();
process.exit(results.every((r) => r[1]) ? 0 : 1);
