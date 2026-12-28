import type { FastifyInstance } from 'fastify';
import { validateEvent, validateComplement, isEventId } from '@signaldoctor/schema';
import { legacyResolver, legacyBackendResolver, type ProjectResolver } from '../tenancy.js';
import type { EventJob, ComplementJob } from '../queue.js';

// The event's source is decided by the credential, never by the request body: backend events
// are the reconciliation's source of truth, and the public SDK token is visible in every page.
// A backend token yields source=backend; the public token yields source=browser, and a body
// that claims source=backend with the public token is refused.
export function registerEventsRoute(
  app: FastifyInstance,
  enqueue: (job: EventJob) => Promise<void>,
  resolve: ProjectResolver = legacyResolver(),
  resolveBackend: ProjectResolver = legacyBackendResolver(),
): void {
  app.post('/events', { bodyLimit: MAX_BROWSER_BODY }, async (req, reply) => {
    const auth = req.headers.authorization;
    let body = req.body;
    let backendProject: string | null;
    let projectId: string | null;
    if (auth) {
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : auth;
      backendProject = await resolveBackend(token);
      projectId = backendProject ?? (await resolve(token));
    } else {
      // The browser SDK sends a simple request with the public token in the body.
      const fromBody = await bodyToken(body, resolve, resolveBackend);
      if ('error' in fromBody) return reply.code(401).send({ error: fromBody.error });
      body = fromBody.rest;
      backendProject = null;
      projectId = fromBody.projectId;
    }
    if (!projectId) return reply.code(401).send({ error: 'invalid token' });

    const claimedId = (body as { event_id?: unknown } | null)?.event_id;
    if (claimedId !== undefined && !isEventId(claimedId)) return reply.code(400).send({ error: 'event_id must be a random v4 UUID' });

    const result = validateEvent(body);
    if (!result.success) return reply.code(422).send({ error: 'invalid event', details: result.errors });

    const claimed = (body as { source?: unknown } | null)?.source;
    if (!backendProject && claimed === 'backend') {
      return reply.code(403).send({ error: 'source=backend requires the backend token' });
    }
    const event = { ...result.data, source: backendProject ? ('backend' as const) : ('browser' as const) };

    await enqueue({ projectId, event, receivedAt: new Date().toISOString(), origin: originOf(req.headers.origin) });
    return reply.code(202).send({ status: 'accepted' });
  });
}

// Small on purpose: an event or a complement is a few hundred bytes.
const MAX_BROWSER_BODY = 16 * 1024;

function originOf(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= 512 ? v : undefined;
}

// Reads the public token out of a browser request body. Only a public (browser) token is accepted
// there: a backend token in a body is refused, never downgraded to a browser one, because a body
// can come from any page. The token is removed before the body goes any further, so it is never
// stored or logged.
async function bodyToken(
  body: unknown,
  resolve: ProjectResolver,
  resolveBackend: ProjectResolver,
): Promise<{ projectId: string | null; rest: Record<string, unknown> } | { error: string }> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'invalid token' };
  const { token, ...rest } = body as Record<string, unknown>;
  if (typeof token !== 'string' || token.length === 0 || token.length > 512) return { error: 'invalid token' };
  if (await resolveBackend(token)) return { error: 'backend tokens are not accepted in a request body' };
  return { projectId: await resolve(token), rest };
}

// The SDK's destination complement: which analytics tools the browser sent a request to around one
// earlier event. Public token in the body only; the project comes from the token, never the body.
export function registerComplementRoute(
  app: FastifyInstance,
  enqueue: (job: ComplementJob) => Promise<void>,
  resolve: ProjectResolver = legacyResolver(),
  resolveBackend: ProjectResolver = legacyBackendResolver(),
): void {
  app.post('/events/complement', { bodyLimit: MAX_BROWSER_BODY }, async (req, reply) => {
    const fromBody = await bodyToken(req.body, resolve, resolveBackend);
    if ('error' in fromBody) return reply.code(401).send({ error: fromBody.error });
    if (!fromBody.projectId) return reply.code(401).send({ error: 'invalid token' });
    const result = validateComplement(fromBody.rest);
    if (!result.success) return reply.code(400).send({ error: 'invalid complement', details: result.errors });
    await enqueue({
      kind: 'complement',
      projectId: fromBody.projectId,
      complement: result.data,
      receivedAt: new Date().toISOString(),
      origin: originOf(req.headers.origin),
    });
    return reply.code(202).send({ status: 'accepted' });
  });
}
