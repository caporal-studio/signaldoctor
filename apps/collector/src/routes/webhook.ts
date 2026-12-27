import type { FastifyInstance } from 'fastify';
import { validateEvent } from '@signaldoctor/schema';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';
import { mapWebhookToEvent } from '../webhook/map.js';
import { checkWebhookAuth } from '../webhook-auth.js';
import type { EventJob } from '../queue.js';
import { hashToken, hashesEqual, isValidProjectId, type WebhookSecretLookup } from '../tenancy.js';

export function registerWebhookRoute(
  app: FastifyInstance,
  plan: TrackingPlan,
  projectId: string,
  enqueue: (job: EventJob) => Promise<void>,
): void {
  app.post<{ Params: { source: string } }>('/ingest/webhook/:source', async (req, reply) => {
    const spec = plan.webhooks[req.params.source];
    if (!spec) return reply.code(404).send({ error: 'unknown webhook source' });

    const header = req.headers['x-signaldoctor-secret'];
    const provided = Array.isArray(header) ? header[0] : header;
    const query = (req.query as Record<string, string | undefined>)?.secret;
    if (!checkWebhookAuth(provided ?? query, spec)) {
      return reply.code(401).send({ error: 'invalid webhook secret' });
    }

    const mapped = mapWebhookToEvent(spec, req.body, new Date().toISOString());
    const resolved = Object.keys(spec.map).filter((k) => k in mapped);
    if (resolved.length === 0) {
      return reply.code(422).send({
        error: 'webhook mapping resolved no fields',
        hint: 'none of the configured paths matched the payload; inspect a real payload and fix the map in signaldoctor.yaml',
        source: req.params.source,
      });
    }

    const result = validateEvent(mapped);
    if (!result.success) return reply.code(422).send({ error: 'mapped event invalid', details: result.errors });

    await enqueue({ projectId, event: result.data, receivedAt: new Date().toISOString() });
    return reply.code(202).send({ status: 'accepted' });
  });
}

// Multi-project webhook: the project is part of the URL and each project has its own
// hashed secret per source, so one project's secret can never ingest into another.
export function registerProjectWebhookRoute(
  app: FastifyInstance,
  planFor: (projectId: string) => TrackingPlan,
  secretHashFor: WebhookSecretLookup,
  enqueue: (job: EventJob) => Promise<void>,
): void {
  app.post<{ Params: { projectId: string; source: string } }>(
    '/ingest/:projectId/webhook/:source',
    async (req, reply) => {
      const { projectId, source } = req.params;
      if (!isValidProjectId(projectId)) return reply.code(404).send({ error: 'unknown project' });

      const header = req.headers['x-signaldoctor-secret'];
      const provided = Array.isArray(header) ? header[0] : header;
      // Query-string secrets stay supported because several store platforms cannot set
      // custom headers on outgoing webhooks.
      const query = (req.query as Record<string, string | undefined>)?.secret;
      const secret = provided ?? query;
      const stored = await secretHashFor(projectId, source);
      if (!secret || !stored || !hashesEqual(hashToken(secret), stored)) {
        return reply.code(401).send({ error: 'invalid webhook secret' });
      }

      const spec = planFor(projectId).webhooks[source];
      if (!spec) return reply.code(404).send({ error: 'unknown webhook source' });

      const mapped = mapWebhookToEvent(spec, req.body, new Date().toISOString());
      const resolved = Object.keys(spec.map).filter((k) => k in mapped);
      if (resolved.length === 0) {
        return reply.code(422).send({
          error: 'webhook mapping resolved no fields',
          hint: 'none of the configured paths matched the payload; inspect a real payload and fix the map for this project',
          source,
        });
      }

      const result = validateEvent(mapped);
      if (!result.success) return reply.code(422).send({ error: 'mapped event invalid', details: result.errors });

      await enqueue({ projectId, event: result.data, receivedAt: new Date().toISOString() });
      return reply.code(202).send({ status: 'accepted' });
    },
  );
}
