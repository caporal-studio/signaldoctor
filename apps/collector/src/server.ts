import Fastify, { type FastifyInstance } from 'fastify';
import { registerEventsRoute, registerComplementRoute } from './routes/events.js';
import { registerBrowserRoutes } from './routes/browser.js';
import { registerWebhookRoute, registerProjectWebhookRoute } from './routes/webhook.js';
import { enqueueEvent, enqueueComplement, type EventJob, type ComplementJob } from './queue.js';
import { loadPlan, createPlanLoader } from './plan.js';
import { assertSecureAuthConfig } from './auth.js';
import { isMultiProject, lookupResolver, type ProjectResolver, type WebhookSecretLookup } from './tenancy.js';
import { createLivePlans, type TrackingPlan } from '@signaldoctor/tracking-plan';

export type MultiProjectOptions = {
  resolve: ProjectResolver;
  resolveBackend: ProjectResolver;
  planFor: (projectId: string) => TrackingPlan;
  secretFor: WebhookSecretLookup;
};

export function buildServer(opts: {
  enqueue: (job: EventJob) => Promise<void>;
  enqueueComplement?: (job: ComplementJob) => Promise<void>;
  plan?: TrackingPlan | (() => TrackingPlan);
  projectId?: string;
  multi?: MultiProjectOptions;
  sdkSource?: string | null;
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
  // The browser SDK posts JSON as text/plain so the request stays "simple" for CORS.
  app.addContentTypeParser('text/plain', { parseAs: 'string' }, (req, body, done) => {
    (req as typeof req & { rawBody?: string }).rawBody = body as string;
    try {
      done(null, (body as string).length === 0 ? undefined : JSON.parse(body as string));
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
  registerBrowserRoutes(app, opts.sdkSource);
  const complement = opts.enqueueComplement ?? (async () => {});
  if (opts.multi) {
    registerEventsRoute(app, opts.enqueue, opts.multi.resolve, opts.multi.resolveBackend);
    registerComplementRoute(app, complement, opts.multi.resolve, opts.multi.resolveBackend);
    registerProjectWebhookRoute(app, opts.multi.planFor, opts.multi.secretFor, opts.enqueue);
    return app;
  }
  registerEventsRoute(app, opts.enqueue);
  registerComplementRoute(app, complement);
  if (opts.plan) registerWebhookRoute(app, opts.plan, opts.projectId ?? 'project_local', opts.enqueue);
  return app;
}

// Entrypoint (not used by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
  assertSecureAuthConfig(); // refuse to boot on an insecure token in production
  const plan = loadPlan();
  const projectId = process.env.PROJECT_ID ?? 'project_local';
  let multi: MultiProjectOptions | undefined;
  let singlePlan: TrackingPlan | (() => TrackingPlan) = plan;
  // With a database, plans edited in the dashboard replace the file plan within PLAN_REFRESH_MS.
  const db = process.env.DATABASE_URL ? await import('./projects-db.js') : undefined;
  const live = db
    ? createLivePlans({
        fromFiles: createPlanLoader(plan),
        listProjects: isMultiProject() ? db.listActiveProjectIds : async () => [projectId],
        fetchYaml: db.fetchStoredPlan,
        intervalMs: Number(process.env.PLAN_REFRESH_MS ?? 15_000),
      })
    : undefined;
  await live?.refresh();
  if (isMultiProject()) {
    if (!db || !live) throw new Error('MULTI_PROJECT=true needs DATABASE_URL');
    multi = {
      resolve: lookupResolver(db.lookupProjectByTokenHash),
      resolveBackend: lookupResolver(db.lookupProjectByBackendTokenHash),
      planFor: live.planFor,
      secretFor: db.lookupWebhookSecret,
    };
  } else if (live) {
    singlePlan = () => live.planFor(projectId);
  }
  const app = buildServer({ enqueue: enqueueEvent, enqueueComplement, plan: singlePlan, projectId, multi });
  const port = Number(process.env.PORT ?? 8080);
  app.listen({ port, host: '0.0.0.0' }).then(() => {
    console.log(`collector listening on :${port} (${multi ? 'multi-project' : 'single-project'} mode)`);
  });
}
