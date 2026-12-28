# Multi-project mode and dashboard login

SignalDoctor can serve many stores (projects) from one installation. This is part of the
MIT core: an agency hosting several clients, or anyone running SignalDoctor for more than
one site, gets the same features as a single-store install.

Single-project mode (the default) keeps working exactly as before: one `COLLECTOR_TOKEN`,
one `PROJECT_ID`, one `signaldoctor.yaml`.

## Dashboard login (both modes)

The dashboard requires a login in production. Users are set in `DASHBOARD_USERS` as
comma-separated `username:hash:projectId` entries. Each user sees only their own project.

```bash
node scripts/hash-password.mjs 'a long password'
# -> pbkdf2-sha256$210000$...$...
```

```env
DASHBOARD_USERS=ana:pbkdf2-sha256$210000$...$...:project_local:admin,vera:pbkdf2-sha256$210000$...$...:project_local
```

The optional fourth field is the role: `viewer` (default; reads everything), `editor` (also
edits the tracking plan) or `admin` (also manages Slack alerts). The middleware forwards the
role and the username, overwriting anything the browser sends, and every save checks it on
the server.

In Docker Compose `.env` files, write each `$` in the hash as `$$`, or Compose will try to
expand it as a variable.

- Without `DASHBOARD_USERS`, a production dashboard answers `503` and shows nothing.
- `DASHBOARD_AUTH=off` turns the login off. Use it only when a proxy in front of the
  dashboard already authenticates every request.
- Outside production (local development) the dashboard stays open, scoped to `PROJECT_ID`.

The login is HTTP Basic over the HTTPS that Caddy already provides.

## Turning on multi-project mode

1. Apply `db/init/007_multi_project.sql`. New installs get it automatically. Existing
   databases do not, because Postgres only runs `db/init` on an empty volume:

   ```bash
   docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T postgres \
     psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < db/init/007_multi_project.sql
   ```

2. Set `MULTI_PROJECT=true` for the collector and the worker. The collector then needs
   `DATABASE_URL` too (the production compose file passes it).

3. Create each project:

   ```bash
   node scripts/new-project.mjs loja_a "Loja A" woocommerce
   ```

   It prints the ingestion token and one webhook secret per source **once**, plus SQL that
   stores only their SHA-256 hashes. Run the SQL against the database and keep the token
   and secrets somewhere safe; they cannot be recovered from the database.

4. Give each project its own tracking plan in `TRACKING_PLAN_DIR/<projectId>.yaml`.
   A project without its own file uses the shared `signaldoctor.yaml`.

5. Add a dashboard user for the project in `DASHBOARD_USERS`.

## What changes for each store

| | Single-project | Multi-project |
|---|---|---|
| Browser SDK `/events` (`source=browser`) | `Authorization: Bearer <COLLECTOR_TOKEN>` | `Authorization: Bearer <project public token>` |
| Server-side `/events` (`source=backend`) | `Authorization: Bearer <COLLECTOR_BACKEND_TOKEN>` | `Authorization: Bearer <project backend token>` |
| Order webhook URL | `/ingest/webhook/<source>` | `/ingest/<projectId>/webhook/<source>` |
| Webhook secret | `WEBHOOK_SECRET_*` env var | per project, stored hashed |
| Tracking plan | `signaldoctor.yaml` | `TRACKING_PLAN_DIR/<projectId>.yaml` (or the shared file) |

Webhook secrets follow the same rules as single-project mode (signature, header, or
`?secret=` only with `allow_query_secret: true`) and only work on their own project's URL.
Shared secrets are stored as SHA-256 hashes. Secrets of signing platforms (WooCommerce,
Shopify) can't be checked from a hash, so they are stored AES-256-GCM encrypted under
`WEBHOOK_SECRETS_KEY` (32 random bytes, base64: `openssl rand -base64 32`), which the
collector needs in its environment. Create such a source with `woocommerce:hmac`:

```bash
WEBHOOK_SECRETS_KEY=... node scripts/new-project.mjs loja_a "Loja A" woocommerce:hmac
```

## Isolation guarantees and how they are tested

- The event's source comes from the credential, never from the request body: the public
  token can only send `source=browser`, and `source=backend` (the reconciliation's source of
  truth) needs the backend token (`apps/collector/src/routes/events.test.ts`).
- The collector resolves a project only from the hash of its token; a token or webhook
  secret of one project is rejected on another (`apps/collector/src/multi-project.test.ts`).
- The worker runs sweeps, evaluations and retention once per active project, and one
  project's failure does not stop the others (`apps/worker/src/projects.test.ts`).
- Every dashboard query is filtered by the logged-in user's project; a test fails if a new
  query is added without that filter (`apps/dashboard/src/lib/queries.scope.test.ts`).
- The middleware always overwrites the project header, so a client cannot pick a project by
  sending it (`apps/dashboard/src/middleware.ts`).

For hosting other people's stores, set `privacy.browser_fields: declared` in each project's
plan, so only canonical and declared fields of browser events are stored.

An end-to-end check runs the collector (real database lookups) and the worker (real store)
against an empty Postgres with `db/init` applied, with two stores: tokens, forged backend
events, signed WooCommerce webhooks across stores, duplicates, a late browser event and
worker isolation (`scripts/e2e-multi-project.mts`, run instructions at the top of the file).

## Setup pages in the dashboard

- **Install:** the head snippet with the project's public token, the purchase snippet, each
  webhook source's URL and how it authenticates, and whether browser events and store
  webhooks arrived in the last 24 h. Needs `COLLECTOR_PUBLIC_URL` (the production compose sets
  it to `https://$SIGNALDOCTOR_DOMAIN`).
- **Tracking plan:** editors edit and save the plan. It is validated (webhook secrets must be
  `WEBHOOK_SECRET_*`, 64 KB at most), kept with a history, and replaces the file plan for that
  project. Collector and worker pick it up within `PLAN_REFRESH_MS` (15 s), no restart.
- **Alerts:** admins save a Slack incoming webhook (stored encrypted under
  `WEBHOOK_SECRETS_KEY`, which the dashboard and worker need) and a minimum severity. Each new
  incident is sent once; turning alerts on starts from that moment; failures are retried up
  to 5 times. Only `https://hooks.slack.com/services/...` is accepted.
- **Expected destinations:** in the plan, `expected_destinations: { destinations: [ga4, meta],
  max_missing_rate: 0.3, min_events: 20 }` on an event raises `destination_missing` for each
  closed hour in which a tool was observed on fewer than 70% of at least 20 browser events.
  "Observed" means the browser sent a request to that tool around the event; it does not show
  that the tool processed it.
- **How the SDK pairs a request with an event:** `track()` sends the event at once, with a random
  `event_id` (UUID v4). The SDK looks at requests fired 2 seconds before and after the call and, 4
  seconds after it (when no later event can still claim one of those requests), sends one short
  complement with the same `event_id` listing the tools it saw. If the page closes first it sends
  a partial one by beacon, where untagged requests stay "unknown". A request that carries a
  transaction id (GA4 `transaction_id`, Meta `order_id`) counts only for the event with that same
  `order_id`, and is "unknown" for an event without one; an untagged request counts only when
  exactly one event could own it, otherwise that tool is "unknown" for those events. Both
  requests are simple (`text/plain`, public token in the body, never in the URL; a backend token
  in a body is refused). The worker accepts one complement per `event_id`, only from the event's
  Origin and only within 34 s of the event by server reception time, in either order. An hour is
  judged 2 minutes after the last complement could arrive; events whose result is unknown, or
  whose complement never came, are left out of the denominator. The alert shows, for that tool,
  total, eligible (its denominator), unknown and coverage (eligible / total), and separately the
  share of complements received. Events from an older SDK (destinations inside the event) still count.
  Only tool names are stored (`destination_events`, `db/init/014_destination_events.sql`).

`scripts/e2e-setup-features.mts` checks all of this against a real Postgres as the app role, and
`scripts/e2e-destination-correlation.mts` checks the pairing (both orders, duplicates, late,
other Origin, other project, ambiguous and partial results, no early alert, retention).

## Row-level security (second wall between projects)

Every data table has a Postgres row-level-security policy (`db/init/008_row_level_security.sql`).
The worker and the dashboard run each query in a transaction that first sets
`app.project_id`, so Postgres itself hides and refuses rows of any other project, even if a
query's own `WHERE` were wrong. Without that setting no rows are visible.

RLS does not apply to superusers, and the Docker image's `POSTGRES_USER` is one. So the apps
must connect as the non-privileged `signaldoctor_app` role:

- **New volume:** set `SIGNALDOCTOR_APP_PASSWORD` in `.env.prod`; `db/init/099_app_role.sh`
  creates the role on first start.
- **Existing database:** apply `007` and `008` as shown above, then
  `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v app_password="$SIGNALDOCTOR_APP_PASSWORD" -f db/init/roles/app_role.sql`.
- Set `APP_DATABASE_URL=postgres://signaldoctor_app:<password>@postgres:5432/<db>` in
  `.env.prod`; the production compose file uses it for collector, worker and dashboard.

In production with `MULTI_PROJECT=true`, the worker and dashboard refuse to query over a
role that bypasses RLS (superuser or `BYPASSRLS`) and say so in the log. The app role can
only read `projects` and `project_webhook_secrets`; creating projects stays an owner task.

Not yet included: self-service project creation (projects are created with
`scripts/new-project.mjs`), and a test of the Docker
init hook inside a real container (its `psql` call was checked against a local Postgres).
