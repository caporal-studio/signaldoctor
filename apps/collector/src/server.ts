import Fastify, { type FastifyInstance } from 'fastify';
import { registerEventsRoute } from './routes/events.js';
import { registerWebhookRoute, registerProjectWebhookRoute } from './routes/webhook.js';
import { enqueueEvent, type EventJob } from './queue.js';
import { loadPlan, createPlanLoader } from './plan.js';
import { assertSecureAuthConfig } from './auth.js';
import { isMultiProject, lookupResolver, type ProjectResolver, type WebhookSecretLookup } from './tenancy.js';
import type { TrackingPlan } from '@signaldoctor/tracking-plan';

export type MultiProjectOptions = {
  resolve: ProjectResolver;
  resolveBackend: ProjectResolver;
  planFor: (projectId: string) => TrackingPlan;
  secretFor: WebhookSecretLookup;
};

export function buildServer(opts: {
  enqueue: (job: EventJob) => Promise<void>;
  plan?: TrackingPlan;
  projectId?: string;
  multi?: MultiProjectOptions;
}): FastifyInstance {
  const app = Fastify({ logger: false });
  // Keep the exact request bytes for webhook HMAC checks (signatures cover the raw body).
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as typeof req & { rawBody?: string }).rawBody = body as string;
    if ((body as string).length === 0) return done(null, undefined);
    try {
      done(null, JSON.parse(body as string));
    } catch {
      const err = new Error('invalid JSON body') as Error & { statusCode: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
    (req as typeof req & { rawBody?: string }).rawBody = body as string;
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });
  app.get('/health', async () => ({ ok: true }));
  if (opts.multi) {
    registerEventsRoute(app, opts.enqueue, opts.multi.resolve, opts.multi.resolveBackend);
    registerProjectWebhookRoute(app, opts.multi.planFor, opts.multi.secretFor, opts.enqueue);
    return app;
  }
  registerEventsRoute(app, opts.enqueue);
  if (opts.plan) registerWebhookRoute(app, opts.plan, opts.projectId ?? 'project_local', opts.enqueue);
  return app;
}

// Entrypoint (not used by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  assertSecureAuthConfig(); // refuse to boot on an insecure token in production
  const plan = loadPlan();
  let multi: MultiProjectOptions | undefined;
  if (isMultiProject()) {
    const db = await import('./projects-db.js');
    multi = {
      resolve: lookupResolver(db.lookupProjectByTokenHash),
      resolveBackend: lookupResolver(db.lookupProjectByBackendTokenHash),
      planFor: createPlanLoader(plan),
      secretFor: db.lookupWebhookSecret,
    };
  }
  const app = buildServer({
    enqueue: enqueueEvent,
    plan,
    projectId: process.env.PROJECT_ID ?? 'project_local',
    multi,
  });
  const port = Number(process.env.PORT ?? 8080);
  app.listen({ port, host: '0.0.0.0' }).then(() => {
    console.log(`collector listening on :${port} (${multi ? 'multi-project' : 'single-project'} mode)`);
  });
}
