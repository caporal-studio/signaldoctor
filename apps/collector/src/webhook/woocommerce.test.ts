import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { buildServer } from '../server.js';
import { lookupResolver } from '../tenancy.js';
import { encryptSecret, decryptSecret } from '../secrets.js';
import type { EventJob } from '../queue.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

// A WooCommerce order webhook as WooCommerce sends it: numeric id, decimal-string total,
// HMAC-SHA256 of the raw body in x-wc-webhook-signature (base64).
const wooPlan: TrackingPlan = {
  events: {},
  webhooks: {
    woocommerce: {
      secret_env: 'WEBHOOK_SECRET_WOOCOMMERCE',
      event_name: 'purchase_completed',
      map: { order_id: 'id', value: 'total', currency: 'currency', status: 'status' },
      signature: { header: 'x-wc-webhook-signature', algorithm: 'hmac-sha256', encoding: 'base64' },
      accept_when: { path: 'status', in: ['processing', 'completed'] },
    },
  },
};
const order = (status: string) => ({ id: 123, total: '100.00', currency: 'BRL', status });
const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body, 'utf8').digest('base64');

let enqueued: EventJob[];
const ORIG = { ...process.env };
beforeEach(() => {
  enqueued = [];
  process.env.WEBHOOK_SECRET_WOOCOMMERCE = 'woo-secret';
});
afterEach(() => { process.env = { ...ORIG }; });

const single = () => buildServer({ enqueue: async (j) => { enqueued.push(j); }, plan: wooPlan, projectId: 'project_local' });
const post = (body: string, headers: Record<string, string>) =>
  single().inject({ method: 'POST', url: '/ingest/webhook/woocommerce', headers: { 'content-type': 'application/json', ...headers }, payload: body });

describe('WooCommerce webhook (single project)', () => {
  it('accepts a correctly signed paid order and converts WooCommerce types', async () => {
    const body = JSON.stringify(order('processing'));
    const res = await post(body, { 'x-wc-webhook-signature': sign(body, 'woo-secret') });
    expect(res.statusCode).toBe(202);
    expect(enqueued[0].event).toMatchObject({ order_id: '123', value: 100, currency: 'BRL', source: 'backend' });
  });
  it('rejects a wrong signature', async () => {
    const body = JSON.stringify(order('processing'));
    const res = await post(body, { 'x-wc-webhook-signature': sign(body, 'other-secret') });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('rejects a body changed after signing', async () => {
    const signed = JSON.stringify(order('processing'));
    const tampered = JSON.stringify({ ...order('processing'), total: '1.00' });
    const res = await post(tampered, { 'x-wc-webhook-signature': sign(signed, 'woo-secret') });
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('does not accept the shared-secret header in place of the signature', async () => {
    const body = JSON.stringify(order('processing'));
    const res = await post(body, { 'x-signaldoctor-secret': 'woo-secret' });
    expect(res.statusCode).toBe(401);
  });
  it('acknowledges unpaid and cancelled orders without turning them into conversions', async () => {
    for (const status of ['pending', 'on-hold', 'cancelled', 'refunded', 'failed']) {
      const body = JSON.stringify(order(status));
      const res = await post(body, { 'x-wc-webhook-signature': sign(body, 'woo-secret') });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ignored' });
    }
    expect(enqueued).toHaveLength(0);
  });
  it('answers the WooCommerce ping sent when the webhook is saved', async () => {
    const res = await single().inject({
      method: 'POST', url: '/ingest/webhook/woocommerce',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'webhook_id=42',
    });
    expect(res.statusCode).toBe(200);
    expect(enqueued).toHaveLength(0);
  });
  it('refuses a decimal total it cannot read instead of guessing', async () => {
    const body = JSON.stringify({ ...order('processing'), total: '1.234,56' });
    const res = await post(body, { 'x-wc-webhook-signature': sign(body, 'woo-secret') });
    expect(res.statusCode).toBe(422);
    expect(enqueued).toHaveLength(0);
  });
});

describe('WooCommerce webhook (multi project, encrypted signing secrets)', () => {
  const key = randomBytes(32).toString('base64');
  const stored: Record<string, string> = {};
  beforeEach(() => {
    process.env.WEBHOOK_SECRETS_KEY = key;
    stored['project_a|woocommerce'] = encryptSecret('secret-a', key);
    stored['project_b|woocommerce'] = encryptSecret('secret-b', key);
  });
  const multi = () => buildServer({
    enqueue: async (j) => { enqueued.push(j); },
    multi: {
      resolve: lookupResolver(async () => null),
      resolveBackend: lookupResolver(async () => null),
      planFor: () => wooPlan,
      secretFor: async (p, s) => (stored[`${p}|${s}`] ? { secretEncrypted: stored[`${p}|${s}`] } : null),
    },
  });
  const postTo = (projectId: string, body: string, signature: string) => multi().inject({
    method: 'POST', url: `/ingest/${projectId}/webhook/woocommerce`,
    headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signature }, payload: body,
  });

  it('accepts an order signed with the project\'s own secret', async () => {
    const body = JSON.stringify(order('completed'));
    const res = await postTo('project_b', body, sign(body, 'secret-b'));
    expect(res.statusCode).toBe(202);
    expect(enqueued[0].projectId).toBe('project_b');
  });
  it('rejects project A\'s signature on project B\'s URL', async () => {
    const body = JSON.stringify(order('completed'));
    const res = await postTo('project_b', body, sign(body, 'secret-a'));
    expect(res.statusCode).toBe(401);
    expect(enqueued).toHaveLength(0);
  });
  it('rejects everything when the encryption key is wrong', async () => {
    process.env.WEBHOOK_SECRETS_KEY = randomBytes(32).toString('base64');
    const body = JSON.stringify(order('completed'));
    const res = await postTo('project_a', body, sign(body, 'secret-a'));
    expect(res.statusCode).toBe(401);
  });
});

describe('secret encryption', () => {
  it('round-trips and fails closed on a wrong key or tampered value', () => {
    const k1 = randomBytes(32).toString('base64');
    const k2 = randomBytes(32).toString('base64');
    const enc = encryptSecret('s3cret', k1);
    expect(enc).not.toContain('s3cret');
    expect(decryptSecret(enc, k1)).toBe('s3cret');
    expect(decryptSecret(enc, k2)).toBeUndefined();
    expect(decryptSecret(enc.slice(0, -4) + 'AAAA', k1)).toBeUndefined();
  });
});
