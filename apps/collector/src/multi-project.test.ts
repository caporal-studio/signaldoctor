import { describe, it, expect, beforeEach } from 'vitest';
import { buildServer } from './server.js';
import { hashToken, lookupResolver } from './tenancy.js';
import type { EventJob } from './queue.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

// Two tenants sharing one collector: every test checks that nothing crosses between them.
const tokenOwners: Record<string, string> = {
  [hashToken('token-a')]: 'project_a',
  [hashToken('token-b')]: 'project_b',
};
const backendOwners: Record<string, string> = {
  [hashToken('backend-a')]: 'project_a',
  [hashToken('backend-b')]: 'project_b',
};
const secretHashes: Record<string, string> = {
  'project_a|woocommerce': hashToken('secret-a'),
  'project_b|woocommerce': hashToken('secret-b'),
};
const plan: TrackingPlan = {
  events: {},
  webhooks: {
    woocommerce: {
      secret_env: 'UNUSED_IN_MULTI_PROJECT', event_name: 'purchase_completed',
      map: { order_id: 'id', value: 'total', currency: 'currency' },
    },
  },
};

const event = {
  event_name: 'purchase_completed', event_type: 'conversion',
  timestamp: '2026-07-07T10:00:00Z', order_id: 'o1', value: 10, currency: 'BRL',
};
const wooPayload = { id: 'wc-1', total: 99.9, currency: 'BRL' };

let enqueued: EventJob[];
const app = () => buildServer({
  enqueue: async (j) => { enqueued.push(j); },
  multi: {
    resolve: lookupResolver(async (h) => tokenOwners[h] ?? null),
    resolveBackend: lookupResolver(async (h) => backendOwners[h] ?? null),
    planFor: () => plan,
    secretFor: async (p, s) => (secretHashes[`${p}|${s}`] ? { secretHash: secretHashes[`${p}|${s}`] } : null),
  },
});

beforeEach(() => { enqueued = []; });

describe('multi-project /events', () => {
  it('tags each event with the project that owns the token', async () => {
    const a = await app().inject({ method: 'POST', url: '/events', headers: { authorization: 'Bearer token-a' }, payload: event });
    const b = await app().inject({ method: 'POST', url: '/events', headers: { authorization: 'Bearer token-b' }, payload: event });
    expect(a.statusCode).toBe(202);
    expect(b.statusCode).toBe(202);
    expect(enqueued.map((j) => j.projectId)).toEqual(['project_a', 'project_b']);
  });
  it('rejects an unknown token, and the legacy dev token is not special', async () => {
    const res = await app().inject({ method: 'POST', url: '/events', headers: { authorization: 'Bearer local-dev-token' }, payload: event });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('accepts backend events only with that project\'s backend token', async () => {
    const res = await app().inject({ method: 'POST', url: '/events', headers: { authorization: 'Bearer backend-b' }, payload: { ...event, source: 'backend' } });
    expect(res.statusCode).toBe(202);
    expect(enqueued[0]).toMatchObject({ projectId: 'project_b', event: { source: 'backend' } });
  });
  it('refuses a forged backend event sent with the public token', async () => {
    const res = await app().inject({ method: 'POST', url: '/events', headers: { authorization: 'Bearer token-a' }, payload: { ...event, source: 'backend' } });
    expect(res.statusCode).toBe(403);
    expect(enqueued).toHaveLength(0);
  });
});

describe('multi-project webhooks', () => {
  it('accepts a project webhook with that project\'s own secret', async () => {
    const res = await app().inject({
      method: 'POST', url: '/ingest/project_b/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'secret-b' }, payload: wooPayload,
    });
    expect(res.statusCode).toBe(202);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0].projectId).toBe('project_b');
  });
  it('rejects project A\'s secret on project B\'s URL', async () => {
    const res = await app().inject({
      method: 'POST', url: '/ingest/project_b/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'secret-a' }, payload: wooPayload,
    });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('rejects a source the project has no secret for', async () => {
    const res = await app().inject({
      method: 'POST', url: '/ingest/project_a/webhook/shopify',
      headers: { 'x-signaldoctor-secret': 'secret-a' }, payload: wooPayload,
    });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('rejects invalid project ids in the URL', async () => {
    const res = await app().inject({
      method: 'POST', url: '/ingest/bad.id/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'secret-a' }, payload: wooPayload,
    });
    expect(res.statusCode).toBe(404);
  });
  it('refuses the secret in the query string unless the plan opts in (URLs end up in logs)', async () => {
    const res = await app().inject({
      method: 'POST', url: '/ingest/project_a/webhook/woocommerce?secret=secret-a', payload: wooPayload,
    });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('accepts the query-string secret when the plan sets allow_query_secret', async () => {
    const optIn: TrackingPlan = { ...plan, webhooks: { woocommerce: { ...plan.webhooks.woocommerce, allow_query_secret: true } } };
    const server = buildServer({
      enqueue: async (j) => { enqueued.push(j); },
      multi: {
        resolve: lookupResolver(async (h) => tokenOwners[h] ?? null),
        resolveBackend: lookupResolver(async () => null),
        planFor: () => optIn,
        secretFor: async (p, s) => (secretHashes[`${p}|${s}`] ? { secretHash: secretHashes[`${p}|${s}`] } : null),
      },
    });
    const res = await server.inject({ method: 'POST', url: '/ingest/project_a/webhook/woocommerce?secret=secret-a', payload: wooPayload });
    expect(res.statusCode).toBe(202);
    expect(enqueued[0].projectId).toBe('project_a');
  });
  it('does not expose the single-project webhook route in multi-project mode', async () => {
    const res = await app().inject({
      method: 'POST', url: '/ingest/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'secret-a' }, payload: wooPayload,
    });
    expect(res.statusCode).toBe(404);
    expect(enqueued).toHaveLength(0);
  });
});
