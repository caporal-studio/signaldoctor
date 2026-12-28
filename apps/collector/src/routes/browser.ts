import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { FastifyInstance } from 'fastify';

// Browsers send events from the store's own domain to this collector. The SDK sends simple
// requests (text/plain, token in the body) that need no preflight; older snippets and other
// clients still send an Authorization header, which needs the preflight answered here. Credentials are bearer tokens, never cookies, so any origin may
// call it; what an origin can do is bounded by the public token it holds (browser events only).
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '86400',
};

function loadSdk(): string | null {
  try {
    return readFileSync(createRequire(import.meta.url).resolve('@signaldoctor/browser/loader'), 'utf8');
  } catch {
    return null;
  }
}

export function registerBrowserRoutes(app: FastifyInstance, sdkSource: string | null = loadSdk()): void {
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (path === '/events' || path === '/events/complement') reply.headers(CORS_HEADERS);
  });
  app.options('/events', async (_req, reply) => reply.code(204).send());
  app.options('/events/complement', async (_req, reply) => reply.code(204).send());

  // The one-line install loads this file (see packages/sdk-browser/src/loader.ts).
  app.get('/sdk.js', async (_req, reply) => {
    if (!sdkSource) return reply.code(404).send({ error: 'browser SDK not built (pnpm --filter @signaldoctor/browser build)' });
    return reply
      .header('content-type', 'application/javascript; charset=utf-8')
      .header('cache-control', 'public, max-age=300')
      .header('x-content-type-options', 'nosniff')
      .send(sdkSource);
  });
}
