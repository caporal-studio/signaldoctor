# Configuration reference

Every setting is an environment variable. The production compose file
([`docker-compose.prod.yml`](../docker-compose.prod.yml)) reads them from `.env.prod`; start from
[`.env.prod.example`](../.env.prod.example). Local development (`docker-compose.yml`) needs none.

Columns: **C** collector, **W** worker, **D** dashboard, **P** Postgres container.

## Core

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `NODE_ENV` | x | x | x | | | Set to `production` in production. It turns on the safety checks below. |
| `DATABASE_URL` | x | x | x | | | Postgres connection. In multi-project production mode it must use the non-privileged `signaldoctor_app` role (the compose file builds it from `APP_DATABASE_URL`). |
| `REDIS_URL` | x | x | | | | Redis for the event queue. |
| `PORT` | x | | | | `8080` | Collector port. |
| `MULTI_PROJECT` | x | x | x | | `false` | `true` serves many projects from one install. See [MULTI_PROJECT.md](./MULTI_PROJECT.md). |
| `PROJECT_ID` | x | x | x | | `project_local` | The single project's id (single-project mode). |
| `SIGNALDOCTOR_DOMAIN` | | | | | | Public domain. Caddy serves it with automatic HTTPS, and compose derives `COLLECTOR_PUBLIC_URL` and `DASHBOARD_PUBLIC_URL` from it. |

## Collector authentication

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `COLLECTOR_TOKEN` | x | | x | | `local-dev-token` outside production | Public token the browser SDK sends (single-project mode). In production the collector refuses to start if it is unset or the dev value. |
| `COLLECTOR_BACKEND_TOKEN` | x | | | | dev value outside production; off in production | Server-side token for `source=backend` events. Never put it in a page. It must differ from `COLLECTOR_TOKEN`. |
| `WEBHOOK_SECRET_<SOURCE>` | x | | | | | Shared secret or HMAC key for a webhook source, named by `secret_env` in the plan (single-project mode). |
| `WEBHOOK_SECRETS_KEY` | x | x | x | | | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts stored HMAC secrets and Slack webhook URLs with AES-256-GCM. Required in multi-project mode. |

In multi-project mode, tokens and secrets are per project and stored in the database: public
tokens as they are (they can only send browser events), backend tokens and shared webhook secrets
as SHA-256 hashes, and HMAC secrets encrypted under `WEBHOOK_SECRETS_KEY`.

## Tracking plan

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `TRACKING_PLAN_PATH` | x | x | x | | `/config/signaldoctor.yaml` | Plan file for single-project mode. |
| `TRACKING_PLAN_DIR` | x | x | x | | | Folder of `<projectId>.yaml` plans for multi-project mode. |
| `PLAN_REFRESH_MS` | x | x | | | `15000` | How often plans saved in the dashboard are reloaded. |

## Dashboard

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `DASHBOARD_USERS` | | | x | | | Comma-separated `username:hash:projectId[:role]`. Hash from `node scripts/hash-password.mjs`. Role: `viewer` (default), `editor`, `admin`. In `.env` files write each `$` as `$$`. |
| `DASHBOARD_AUTH` | | | x | | | `off` disables the login. Only behind a proxy that already authenticates every request. Without users and without this, a production dashboard answers `503`. |
| `COLLECTOR_PUBLIC_URL` | | | x | | | Where browsers reach the collector; used in the Install page snippet. |
| `DASHBOARD_PUBLIC_URL` | | x | | | | Dashboard address used in alert links. |

## Alerts

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `NOTIFY_INTERVAL_MS` | | x | | | `30000` | How often new incidents are sent to Slack. Each incident is sent once, with up to 5 attempts. |
| `SLACK_ALLOW_ANY_HOST` | | x | x | | | `true` accepts webhook URLs outside `https://hooks.slack.com/services/`. Ignored in production; for local tests only. |

## Detection tuning

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `SWEEP_INTERVAL_MS` | | x | | | `60000` | Reconciliation orphan sweep. |
| `FIELD_EVAL_INTERVAL_MS` | | x | | | `60000` | `field_break` evaluation. |
| `FIELD_MIN_VOLUME` | | x | | | `30` | Events a window needs before `field_break` can fire. |
| `FIELD_JUMP_FACTOR` | | x | | | `2` | How much the missing rate must grow over the previous window. |
| `VOLUME_EVAL_INTERVAL_MS` | | x | | | `60000` | `volume_drop` and `destination_missing` evaluation. |
| `DESTINATION_EVAL_MARGIN_MS` | | x | | | `120000` | Wait after an hour's last complement could arrive before judging `destination_missing`. |

## Retention

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `FIELD_STATS_GC_INTERVAL_MS` | | x | | | `86400000` | How often old aggregates are deleted. |
| `FIELD_STATS_RETENTION_DAYS` | | x | | | `30` | Field statistics. |
| `VOLUME_RETENTION_DAYS` | | x | | | `30` | Hourly volume counts. |
| `EVENT_DESTINATIONS_RETENTION_DAYS` | | x | | | `30` | Per-destination aggregates and expected-destination windows. |

Raw events and incidents are not deleted automatically yet.

## Database container

| Variable | C | W | D | P | Default | Meaning |
|---|---|---|---|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | | | | x | | Owner account and database, created on the first start. |
| `SIGNALDOCTOR_APP_PASSWORD` | | | | x | | Creates the `signaldoctor_app` role (no superuser, no BYPASSRLS) on the first start. Without it, row-level security does not protect anything, because superusers bypass it. |
| `APP_DATABASE_URL` | x | x | x | | owner URL | Compose builds `DATABASE_URL` from it; point it at `signaldoctor_app`. |

## Safety checks in production

With `NODE_ENV=production`:

- The collector refuses to start with an unset or dev `COLLECTOR_TOKEN` (single-project mode),
  and rejects the dev tokens in multi-project mode.
- With `MULTI_PROJECT=true`, the worker refuses to run on a role that bypasses row-level security.
- The dashboard refuses to serve without `DASHBOARD_USERS`, unless `DASHBOARD_AUTH=off`.
- Slack webhooks must be on `hooks.slack.com`.
