import type { FastifyInstance } from 'fastify';
import { validateEvent } from '@signaldoctor/schema';
import { legacyResolver, legacyBackendResolver, type ProjectResolver } from '../tenancy.js';
import type { EventJob } from '../queue.js';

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
  app.post('/events', async (req, reply) => {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : auth;

    const backendProject = await resolveBackend(token);
    const projectId = backendProject ?? (await resolve(token));
    if (!projectId) return reply.code(401).send({ error: 'invalid token' });

    const result = validateEvent(req.body);
    if (!result.success) return reply.code(422).send({ error: 'invalid event', details: result.errors });

    const claimed = (req.body as { source?: unknown } | null)?.source;
    if (!backendProject && claimed === 'backend') {
      return reply.code(403).send({ error: 'source=backend requires the backend token' });
    }
    const event = { ...result.data, source: backendProject ? ('backend' as const) : ('browser' as const) };

    await enqueue({ projectId, event, receivedAt: new Date().toISOString() });
    return reply.code(202).send({ status: 'accepted' });
  });
}
