import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { validateEvent } from '@signaldoctor/schema';
import type { TrackingPlan, WebhookSpec } from '@signaldoctor/tracking-plan';
import { mapWebhookToEvent } from '../webhook/map.js';
import { isAccepted, verifySignature } from '../webhook/verify.js';
import { checkWebhookAuth, resolveWebhookSecret } from '../webhook-auth.js';
import type { EventJob } from '../queue.js';
import { decryptSecret } from '../secrets.js';
import { hashToken, hashesEqual, isValidProjectId, type WebhookSecretLookup } from '../tenancy.js';

type RawRequest = FastifyRequest & { rawBody?: string };

function header(req: FastifyRequest, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

// The shared secret travels in the x-signaldoctor-secret header. ?secret= is accepted only
// when the plan opts in (allow_query_secret), because URLs are written to access logs.
function providedSecret(req: FastifyRequest, spec: WebhookSpec): string | undefined {
  const fromHeader = header(req, 'x-signaldoctor-secret');
  if (fromHeader) return fromHeader;
  if (!spec.allow_query_secret) return undefined;
  return (req.query as Record<string, string | undefined>)?.secret;
}

// WooCommerce sends a form-encoded `webhook_id=<n>` ping when a webhook is saved. It carries no
// order, so it is acknowledged without authentication or ingestion.
function isWooPing(req: FastifyRequest): boolean {
  const body = req.body as Record<string, unknown> | undefined;
  return typeof body === 'object' && body !== null && Object.keys(body).length === 1 && 'webhook_id' in body
    && String(header(req, 'content-type') ?? '').startsWith('application/x-www-form-urlencoded');
}

async function ingest(
  req: RawRequest,
  reply: FastifyReply,
  spec: WebhookSpec,
  projectId: string,
  source: string,
  auth: { signatureSecret: () => Promise<string | undefined>; sharedSecretOk: (s: string | undefined) => Promise<boolean> },
  enqueue: (job: EventJob) => Promise<void>,
) {
  if (isWooPing(req)) return reply.code(200).send({ status: 'pong' });

  const authorized = spec.signature
    ? verifySignature(req.rawBody, await auth.signatureSecret(), spec.signature, header(req, spec.signature.header))
    : await auth.sharedSecretOk(providedSecret(req, spec));
  if (!authorized) return reply.code(401).send({ error: spec.signature ? 'invalid webhook signature' : 'invalid webhook secret' });

  // Unpaid, cancelled or otherwise filtered statuses are acknowledged (so the platform does not
  // retry or disable the webhook) but never become conversions.
  if (!isAccepted(spec.accept_when, req.body)) return reply.code(200).send({ status: 'ignored' });

  const mapped = mapWebhookToEvent(spec, req.body, new Date().toISOString());
  const resolved = Object.keys(spec.map).filter((k) => k in mapped);
  if (resolved.length === 0) {
    return reply.code(422).send({
      error: 'webhook mapping resolved no fields',
      hint: 'none of the configured paths matched the payload; inspect a real payload and fix the webhook map',
      source,
    });
  }

  const result = validateEvent(mapped);
  if (!result.success) return reply.code(422).send({ error: 'mapped event invalid', details: result.errors });

  await enqueue({ projectId, event: result.data, receivedAt: new Date().toISOString() });
  return reply.code(202).send({ status: 'accepted' });
}

export function registerWebhookRoute(
  app: FastifyInstance,
  plan: TrackingPlan | (() => TrackingPlan),
  projectId: string,
  enqueue: (job: EventJob) => Promise<void>,
): void {
  app.post<{ Params: { source: string } }>('/ingest/webhook/:source', async (req, reply) => {
    const current = typeof plan === 'function' ? plan() : plan;
    const spec = current.webhooks[req.params.source];
    if (!spec) return reply.code(404).send({ error: 'unknown webhook source' });
    return ingest(req, reply, spec, projectId, req.params.source, {
      signatureSecret: async () => resolveWebhookSecret(spec),
      sharedSecretOk: async (s) => checkWebhookAuth(s, spec),
    }, enqueue);
  });
}

// Multi-project webhook: the project is part of the URL and each project has its own secret per
// source (hashed for shared secrets, encrypted for HMAC-signing secrets), so one project's
// secret can never ingest into another.
export function registerProjectWebhookRoute(
  app: FastifyInstance,
  planFor: (projectId: string) => TrackingPlan,
  secretFor: WebhookSecretLookup,
  enqueue: (job: EventJob) => Promise<void>,
): void {
  app.post<{ Params: { projectId: string; source: string } }>(
    '/ingest/:projectId/webhook/:source',
    async (req, reply) => {
      const { projectId, source } = req.params;
      if (!isValidProjectId(projectId)) return reply.code(404).send({ error: 'unknown project' });
      // An unknown source answers like a wrong secret, so the URL does not reveal which
      // sources a project has configured.
      const spec = planFor(projectId).webhooks[source];
      if (!spec) return reply.code(401).send({ error: 'invalid webhook secret' });
      return ingest(req, reply, spec, projectId, source, {
        signatureSecret: async () => {
          const stored = await secretFor(projectId, source);
          return stored?.secretEncrypted ? decryptSecret(stored.secretEncrypted, process.env.WEBHOOK_SECRETS_KEY) : undefined;
        },
        sharedSecretOk: async (s) => {
          const stored = await secretFor(projectId, source);
          return !!s && !!stored?.secretHash && hashesEqual(hashToken(s), stored.secretHash);
        },
      }, enqueue);
    },
  );
}
