import Fastify, { type FastifyInstance } from 'fastify';
import { registerEventsRoute } from './routes/events.js';
import { registerWebhookRoute } from './routes/webhook.js';
import { enqueueEvent, type EventJob } from './queue.js';
import { loadPlan } from './plan.js';
import { assertSecureAuthConfig } from './auth.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

export function buildServer(opts: {
  enqueue: (job: EventJob) => Promise<void>;
  plan?: TrackingPlan;
  projectId?: string;
}): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ ok: true }));
  registerEventsRoute(app, opts.enqueue);
  if (opts.plan) registerWebhookRoute(app, opts.plan, opts.projectId ?? 'project_local', opts.enqueue);
  return app;
}

// Entrypoint (not used by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  assertSecureAuthConfig(); // refuse to boot on an insecure token in production
  const app = buildServer({
    enqueue: enqueueEvent,
    plan: loadPlan(),
    projectId: process.env.PROJECT_ID ?? 'project_local',
  });
  const port = Number(process.env.PORT ?? 8080);
  app.listen({ port, host: '0.0.0.0' }).then(() => {
    console.log(`collector listening on :${port}`);
  });
}
