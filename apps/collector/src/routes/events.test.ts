import { describe, it, expect, beforeEach } from 'vitest';
import { buildServer } from '../server.js';
import type { EventJob } from '../queue.js';

const validPurchase = {
  event_name: 'purchase_completed',
  event_type: 'conversion',
  timestamp: '2026-07-07T10:00:00Z',
  order_id: 'order_789',
  value: 249.9,
  currency: 'BRL',
};

describe('POST /events', () => {
  let enqueued: EventJob[];
  const app = () => buildServer({ enqueue: async (j) => { enqueued.push(j); } });

  beforeEach(() => { enqueued = []; });

  it('rejects requests without a valid token', async () => {
    const res = await app().inject({ method: 'POST', url: '/events', payload: validPurchase });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });

  it('rejects a schema-invalid event with 422', async () => {
    const res = await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-token' },
      payload: { event_name: 'purchase_completed' },
    });
    expect(res.statusCode).toBe(422);
    expect(enqueued).toHaveLength(0);
  });

  it('accepts a valid event and enqueues it', async () => {
    const res = await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-token' },
      payload: validPurchase,
    });
    expect(res.statusCode).toBe(202);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0].projectId).toBe('project_local');
    expect(enqueued[0].event.order_id).toBe('order_789');
  });

  it('accepts source=backend only with the backend token', async () => {
    const res = await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-backend-token' },
      payload: { ...validPurchase, source: 'backend' },
    });
    expect(res.statusCode).toBe(202);
    expect(enqueued[0].projectId).toBe('project_local');
    expect(enqueued[0].event.source).toBe('backend');
  });

  it('marks events sent with the backend token as backend even without a source field', async () => {
    await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-backend-token' },
      payload: validPurchase,
    });
    expect(enqueued[0].event.source).toBe('backend');
  });

  it('refuses source=backend from the public SDK token (forged source of truth)', async () => {
    const res = await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-token' },
      payload: { ...validPurchase, source: 'backend' },
    });
    expect(res.statusCode).toBe(403);
    expect(enqueued).toHaveLength(0);
  });

  it('forces source=browser for the public SDK token', async () => {
    await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-token' },
      payload: { ...validPurchase, source: 'browser' },
    });
    expect(enqueued[0].event.source).toBe('browser');
  });

  it('defaults source to browser when omitted', async () => {
    const res = await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-token' },
      payload: validPurchase,
    });
    expect(res.statusCode).toBe(202);
    expect(enqueued[0].event.source).toBe('browser');
  });

  it('preserves custom fields on a non-purchase event through validate -> enqueue', async () => {
    const res = await app().inject({
      method: 'POST',
      url: '/events',
      headers: { authorization: 'Bearer local-dev-backend-token' },
      payload: {
        event_name: 'lead_captured',
        event_type: 'lead',
        timestamp: '2026-07-08T10:00:00Z',
        source: 'backend',
        lead_id: 'L123',
        email: 'User@X.com',
      },
    });
    expect(res.statusCode).toBe(202);
    expect(enqueued).toHaveLength(1);
    const event = enqueued[0].event as unknown as Record<string, unknown>;
    expect(event.lead_id).toBe('L123');
    expect(event.email).toBe('User@X.com');
  });
});
