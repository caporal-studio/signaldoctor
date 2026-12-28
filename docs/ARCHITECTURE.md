# Architecture

SignalDoctor is six containers: a public intake (collector), a queue (Redis), the engine that
checks events (worker), the database (Postgres), the dashboard, and a reverse proxy with HTTPS
(Caddy, production only). Everything is in this repository and MIT-licensed.

```
                       ┌──────────── Caddy (HTTPS, production) ────────────┐
Browser SDK  ──/events─┤                                                    │
Backend API  ──/events─┼──> Collector ──> Redis (BullMQ) ──> Worker ──> PostgreSQL <── Dashboard
Store webhook ─/ingest─┤     Fastify       queue              │           (RLS)        Next.js
Page <script> ─/sdk.js─┘                                      └──> Slack
```

## Request path of one event

1. **Collector** (`apps/collector`) authenticates the request, validates the event against the
   canonical schema (`packages/schema`) and puts a job on the queue. It answers `202` at once, so
   a slow database never slows down the store's page.
   - `/events` takes browser events with the public token and backend events with the backend
     token. The source is decided by the token, never by the body, so a page cannot forge
     backend events (`403`).
   - `/ingest/webhook/:source` (single project) and `/ingest/:projectId/webhook/:source`
     (multi-project) turn a store's order webhook into a canonical event through the plan's
     `webhooks` map, after checking the shared secret or the HMAC signature.
   - `/sdk.js` serves the browser loader, and `/events` answers CORS so any store domain can
     call it.
2. **Redis** holds the jobs, so traffic bursts wait in line instead of being dropped.
3. **Worker** (`apps/worker`) takes each job and runs the steps below. Every database query runs
   in a short transaction scoped to the event's project (`scoped()` in `db.ts`):
   - privacy filtering (`privacy.browser_fields`);
   - contract checks (`checks/`): required fields, duplicates;
   - reconciliation on arrival (`reconcile/`);
   - counters for field health, hourly volume and destinations;
   - discovery of undeclared events.
   Timers in the same process run the periodic jobs: orphan sweep, `field_break`, `volume_drop`,
   `destination_missing`, Slack notification and retention.
4. **Postgres** stores events (partitioned by arrival time), incidents and the aggregates.
5. **Dashboard** (`apps/dashboard`) reads the database with server components and writes only
   through server actions that check the user's role.

## Detection modes

| Mode | Where | Fires |
|---|---|---|
| Contract | `worker/src/checks`, `worker/src/fieldstats` | `missing_required_field`, `duplicate_event`, `field_break` |
| Reconciliation | `worker/src/reconcile` | `reconcile_orphan_backend`, `reconcile_field_mismatch`, `reconcile_orphan_browser`, `reconcile_late_browser` |
| Volume baseline | `worker/src/volume` | `volume_drop` |
| Destinations | `sdk-browser` (observation), `worker/src/expected` | `destination_missing` |

The classifiers are pure functions with their own unit tests; the database and timers are kept in
separate modules (`db.ts`, `evaluate.ts`).

## Browser SDK

`packages/sdk-browser` wraps `fetch`, `XMLHttpRequest` and `sendBeacon` to observe which
analytics endpoints (GA4, Meta, TikTok, Google Ads, Pinterest) the browser sent a request to
around each event. That shows a tag fired, not that the tool processed it. It only observes: requests go out unchanged, and an error inside the SDK is swallowed so it never breaks
the page. `loader.ts` is the queue-based one-line install served at `/sdk.js`.

## Multi-project isolation

When `MULTI_PROJECT=true`:

- Each project has its own public token, backend token and webhook secrets. Public tokens are
  stored as they are (they can only send browser events); backend tokens and shared secrets as
  SHA-256 hashes; HMAC secrets and Slack URLs encrypted with AES-256-GCM under
  `WEBHOOK_SECRETS_KEY`.
- Every data table has a row-level security policy
  `project_id = current_setting('app.project_id', true)`. The services connect as
  `signaldoctor_app`, which is neither superuser nor BYPASSRLS, and set `app.project_id` in the
  transaction of each query. A query without a project sees no rows.
- In production the worker refuses to run on a role that would bypass these policies.
- Dashboard users are bound to one project. The middleware sets the project, role and user
  headers itself, overwriting anything the browser sends.

## Tracking plans

`packages/tracking-plan` parses and validates plans. `live.ts` keeps an in-memory copy per
project, refreshed every `PLAN_REFRESH_MS`: a plan saved in the dashboard wins over the file plan,
and a stored plan that stops validating falls back to the file. See
[TRACKING_PLAN.md](./TRACKING_PLAN.md).

## Resource use

Measured on 2026-12-27 with the production builds on one machine (Postgres 16, Redis 7,
single-project mode): about 370 MB of memory at rest for the whole stack without Caddy, and about
520 MB at the peak of a burst of 20,000 events sent in 4 seconds. The worker processed the burst
in under a minute, with no errors. This is one local measurement, not a load test of a real store.

## Repository layout

```
apps/
  collector/        Fastify intake: /events, /ingest, /sdk.js, /health
  worker/           BullMQ consumer, detection modes, timers, alerts
  dashboard/        Next.js app: incidents, events, reconciliation, discovered,
                    field health, volume, destinations, tracking plan, install, alerts
packages/
  schema/           canonical event contract (Zod)
  sdk-browser/      observe-only SDK and the one-line loader
  tracking-plan/    YAML plan parsing, validation and live reload
db/init/            SQL migrations, applied in order on an empty database
  roles/            the non-privileged app role (created by 099_app_role.sh)
scripts/            project creation, password hashing, end-to-end checks, detection gate
docs/               guides; docs/gates/ keeps recorded quality gates
enterprise/         reserved, empty
docker-compose.yml        local development
docker-compose.prod.yml   production with Caddy and HTTPS
Caddyfile                 routes for production
signaldoctor.example.yaml example tracking plan
```

## Database migrations

`db/init` files run in name order the first time Postgres starts on an empty volume. An existing
database does not get new files automatically; apply each new file with `psql`, in order (see
[DEPLOY.md](./DEPLOY.md) and [MULTI_PROJECT.md](./MULTI_PROJECT.md)). Each file is written to be
safe to run twice (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`).
