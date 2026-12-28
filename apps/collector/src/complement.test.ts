import { describe, it, expect, beforeEach } from 'vitest';
import { buildServer } from './server.js';
import { hashToken, lookupResolver } from './tenancy.js';
import type { ComplementJob, EventJob } from './queue.js';

// The browser path: simple requests (text/plain) with the public token in the body, for the
// event and for its destination complement. Two tenants, so nothing may cross between them.
const owners: Record<string, string> = { [hashToken('token-a')]: 'project_a', [hashToken('token-b')]: 'project_b' };
const backend: Record<string, string> = { [hashToken('backend-a')]: 'project_a' };
const ID = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const event = { event_name: 'purchase_completed', event_type: 'conversion', timestamp: '2026-12-28T10:00:00Z', order_id: 'o1', value: 10, currency: 'BRL', event_id: ID };

let events: EventJob[];
let complements: ComplementJob[];
const app = () => buildServer({
  enqueue: async (j) => { events.push(j); },
  enqueueComplement: async (j) => { complements.push(j); },
  multi: {
    resolve: lookupResolver(async (h) => owners[h] ?? null),
    resolveBackend: lookupResolver(async (h) => backend[h] ?? null),
    planFor: () => ({ events: {}, webhooks: {} }),
    secretFor: async () => null,
  },
});
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  app().inject({ method: 'POST', url, headers: { 'content-type': 'text/plain', origin: 'https://shop-a.com', ...headers }, payload: JSON.stringify(body) });

beforeEach(() => { events = []; complements = []; });

describe('browser event as a simple request', () => {
  it('accepts the public token in a text/plain body, strips it, keeps the origin', async () => {
    const res = await post('/events', { token: 'token-a', ...event });
    expect(res.statusCode).toBe(202);
    expect(events[0].projectId).toBe('project_a');
    expect(events[0].event.source).toBe('browser');
    expect(events[0].origin).toBe('https://shop-a.com');
    expect(JSON.stringify(events[0])).not.toContain('token-a');
  });
  it('refuses a backend token in the body, without downgrading it', async () => {
    const res = await post('/events', { token: 'backend-a', ...event });
    expect(res.statusCode).toBe(401);
    expect(events).toHaveLength(0);
  });
  it('refuses source=backend from a browser body', async () => {
    expect((await post('/events', { token: 'token-a', ...event, source: 'backend' })).statusCode).toBe(403);
  });
  it('answers 400 for an event_id that is not a random v4 UUID', async () => {
    for (const bad of ['1', 'order-1', '3f2a9c1e-5b7d-1e8a-9c21-7d4e5f6a8b90']) {
      expect((await post('/events', { token: 'token-a', ...event, event_id: bad })).statusCode).toBe(400);
    }
  });
  it('ignores a project_id in the body: the token decides the project', async () => {
    await post('/events', { token: 'token-a', ...event, project_id: 'project_b' });
    expect(events[0].projectId).toBe('project_a');
  });
  it('refuses an oversized body', async () => {
    const res = await post('/events', { token: 'token-a', ...event, pad: 'x'.repeat(20_000) });
    expect(res.statusCode).toBe(413);
  });
  it('answers CORS on the event and complement paths', async () => {
    for (const url of ['/events', '/events/complement']) {
      const res = await app().inject({ method: 'OPTIONS', url });
      expect(res.statusCode).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('*');
    }
  });
  it('still accepts the Authorization header (older snippets, server clients)', async () => {
    const res = await app().inject({ method: 'POST', url: '/events', headers: { authorization: 'Bearer token-b' }, payload: event });
    expect(res.statusCode).toBe(202);
    expect(events[0].projectId).toBe('project_b');
  });
});

describe('POST /events/complement', () => {
  it('queues a valid complement for the token\'s project', async () => {
    const res = await post('/events/complement', { token: 'token-a', event_id: ID, destinations: ['ga4'], ambiguous: ['meta'], partial: false });
    expect(res.statusCode).toBe(202);
    expect(complements[0]).toMatchObject({ kind: 'complement', projectId: 'project_a', origin: 'https://shop-a.com', complement: { event_id: ID, destinations: ['ga4'], ambiguous: ['meta'], partial: false } });
    expect(JSON.stringify(complements[0])).not.toContain('token-a');
  });
  it('refuses an unknown token, a backend token and a missing token', async () => {
    expect((await post('/events/complement', { token: 'nope', event_id: ID, destinations: [] })).statusCode).toBe(401);
    expect((await post('/events/complement', { token: 'backend-a', event_id: ID, destinations: [] })).statusCode).toBe(401);
    expect((await post('/events/complement', { event_id: ID, destinations: [] })).statusCode).toBe(401);
    expect(complements).toHaveLength(0);
  });
  it('answers 400 for a bad event_id, an unknown destination or an unknown field', async () => {
    expect((await post('/events/complement', { token: 'token-a', event_id: '1', destinations: [] })).statusCode).toBe(400);
    expect((await post('/events/complement', { token: 'token-a', event_id: ID, destinations: ['evil'] })).statusCode).toBe(400);
    expect((await post('/events/complement', { token: 'token-a', event_id: ID, destinations: [], project_id: 'project_b' })).statusCode).toBe(400);
    expect(complements).toHaveLength(0);
  });
});
