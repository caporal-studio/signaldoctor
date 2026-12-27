import { describe, it, expect } from 'vitest';
import { buildServer } from '../server.js';

const app = (sdkSource: string | null = 'console.log("sdk")') => buildServer({ enqueue: async () => {}, sdkSource });

describe('browser routes', () => {
  it('answers the CORS preflight for /events', async () => {
    const res = await app().inject({ method: 'OPTIONS', url: '/events', headers: { origin: 'https://loja.example', 'access-control-request-method': 'POST' } });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(String(res.headers['access-control-allow-headers'])).toContain('authorization');
  });
  it('adds CORS headers to /events responses, including refusals', async () => {
    const res = await app().inject({ method: 'POST', url: '/events', payload: {} });
    expect(res.statusCode).toBe(401);
    expect(res.headers['access-control-allow-origin']).toBe('*');
  });
  it('does not open CORS on webhook routes', async () => {
    const res = await app().inject({ method: 'POST', url: '/ingest/webhook/x', payload: {} });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('serves the SDK loader as JavaScript', async () => {
    const res = await app().inject({ method: 'GET', url: '/sdk.js' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/javascript');
    expect(res.body).toContain('sdk');
  });
  it('loads the real built loader by default', async () => {
    const res = await buildServer({ enqueue: async () => {} }).inject({ method: 'GET', url: '/sdk.js' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('signaldoctor');
  });
  it('says so when the SDK is not built', async () => {
    const res = await app(null).inject({ method: 'GET', url: '/sdk.js' });
    expect(res.statusCode).toBe(404);
  });
});
