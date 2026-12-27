import type { FastifyInstance } from 'fastify';
import { validateEvent } from '@signaldoctor/schema';
import { legacyResolver, type ProjectResolver } from '../tenancy.js';
import type { EventJob } from '../queue.js';

export function registerEventsRoute(
  app: FastifyInstance,
  enqueue: (job: EventJob) => Promise<void>,
  resolve: ProjectResolver = legacyResolver(),
): void {
  app.post('/events', async (req, reply) => {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7) : auth;
    const projectId = await resolve(token);
    if (!projectId) return reply.code(401).send({ error: 'invalid token' });

    const result = validateEvent(req.body);
    if (!result.success) return reply.code(422).send({ error: 'invalid event', details: result.errors });

    await enqueue({ projectId, event: result.data, receivedAt: new Date().toISOString() });
    return reply.code(202).send({ status: 'accepted' });
  });
}
