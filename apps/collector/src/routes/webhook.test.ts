import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import { registerWebhookRoute } from './webhook.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import type { EventJob } from '../queue.js';

const plan: TrackingPlan = {
  events: {},
  webhooks: {
    woocommerce: {
      secret_env: 'WH_WOO', event_name: 'purchase_completed',
      map: { order_id: 'id', value: 'total', currency: 'currency', email: 'billing.email' },
    },
  },
};

function app(enqueued: EventJob[]) {
  const f = Fastify({ logger: false });
  registerWebhookRoute(f, plan, 'project_local', async (j) => { enqueued.push(j); });
  return f;
}

beforeEach(() => { process.env.WH_WOO = 'woo-secret'; });
afterEach(() => { delete process.env.WH_WOO; });

const wooPayload = { id: 'wc-7', total: 199.9, currency: 'BRL', billing: { email: 'b@x.com' } };

describe('POST /ingest/webhook/:source', () => {
  it('404 for an unknown source', async () => {
    const enq: EventJob[] = [];
    const res = await app(enq).inject({ method: 'POST', url: '/ingest/webhook/shopify', payload: wooPayload });
    expect(res.statusCode).toBe(404);
    expect(enq).toHaveLength(0);
  });
  it('401 without a valid secret', async () => {
    const enq: EventJob[] = [];
    const res = await app(enq).inject({ method: 'POST', url: '/ingest/webhook/woocommerce', payload: wooPayload });
    expect(res.statusCode).toBe(401);
    expect(enq).toHaveLength(0);
  });
  it('202 and enqueues a mapped canonical event with the secret', async () => {
    const enq: EventJob[] = [];
    const res = await app(enq).inject({
      method: 'POST', url: '/ingest/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'woo-secret' }, payload: wooPayload,
    });
    expect(res.statusCode).toBe(202);
    expect(enq).toHaveLength(1);
    expect(enq[0].event.event_name).toBe('purchase_completed');
    expect(enq[0].event.source).toBe('backend');
    expect(enq[0].event.order_id).toBe('wc-7');
    expect((enq[0].event as Record<string, unknown>).email).toBe('b@x.com');
  });
  it('422 when the payload is envelope-shaped and no mapped paths resolve', async () => {
    const enq: EventJob[] = [];
    // The map expects id/total/currency/billing.email at the root, but this platform
    // wraps the order in an envelope. Every path resolves to undefined, so without the
    // guard this would silently pass validation with just the 4 base fields and get
    // enqueued (then dropped at reconciliation, since it has no order_id/match_key).
    const res = await app(enq).inject({
      method: 'POST', url: '/ingest/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'woo-secret' },
      payload: { order: { id: 'wc-9', total: 10 } },
    });
    expect(res.statusCode).toBe(422);
    expect(enq).toHaveLength(0);
    const body = res.json();
    expect(body.error).toBe('webhook mapping resolved no fields');
  });
  it('422 when the mapped event fails schema validation', async () => {
    const enq: EventJob[] = [];
    // event_name missing from the map is fine (spec supplies it); force invalid via a bad timestamp path is hard,
    // so instead point at a source whose map yields a non-string event_name is impossible — use a payload that
    // maps value to a non-number to trip the schema.
    const res = await app(enq).inject({
      method: 'POST', url: '/ingest/webhook/woocommerce',
      headers: { 'x-signaldoctor-secret': 'woo-secret' },
      payload: { id: 'wc-8', total: 'not-a-number', currency: 'BRL' },
    });
    expect(res.statusCode).toBe(422);
    expect(enq).toHaveLength(0);
  });
});
