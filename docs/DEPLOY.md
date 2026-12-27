# Deploy: zero to live on a server

This walks through taking SignalDoctor from "runs on my laptop" to a real,
publicly reachable, HTTPS-secured install on your own server — the setup
you need before an e-commerce platform can actually deliver webhooks to it
(platforms require a public URL; `localhost` doesn't count).

Total time: 15–30 minutes, most of it waiting on DNS.

## 1. Get a small VPS

Any small Linux VPS works — SignalDoctor's 6 containers are lightweight.
1 vCPU / 2 GB RAM is enough for a single store's traffic. Providers like
Hetzner, DigitalOcean, or Linode all work; pick whichever you already have an
account with.

You just need SSH access and a public IPv4 address.

## 2. Point a domain at it

In your DNS provider, create an **A record** for the (sub)domain you want to
use, pointing at your VPS's IP address:

```
track.example.com.   A   203.0.113.10
```

DNS propagation can take a few minutes to a few hours. You can move on while
it propagates — just don't expect HTTPS to work until it has.

## 3. Install Docker on the server

SSH in and install Docker + the Compose plugin (Ubuntu/Debian example):

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
# log out and back in for the group change to apply
```

For other distros, follow [Docker's official install docs](https://docs.docker.com/engine/install/).

## 4. Clone the repo

```bash
git clone <repo-url> signaldoctor
cd signaldoctor
```

## 5. Configure your secrets: `.env.prod`

Copy the example and fill in real values:

```bash
cp .env.prod.example .env.prod
```

Edit `.env.prod`:

| Variable | What it is |
|---|---|
| `SIGNALDOCTOR_DOMAIN` | The domain you pointed at the server in step 2 (e.g. `track.example.com`). Caddy uses this to request its HTTPS certificate. |
| `COLLECTOR_TOKEN` | The public Bearer token your browser SDK uses against `/events`. It is visible in your pages, so it can only send `source=browser` events. Generate a long random string (e.g. `openssl rand -hex 32`). |
| `COLLECTOR_BACKEND_TOKEN` | The server-side token for backend integrations that POST `source=backend` events to `/events`. Keep it off every page; it must differ from `COLLECTOR_TOKEN`. Store webhooks don't need it (they use `WEBHOOK_SECRET_*`). |
| `PROJECT_ID` | An identifier for this install/project (any short string). |
| `WEBHOOK_SECRET_WOOCOMMERCE` (and one `WEBHOOK_SECRET_*` per webhook source you configure) | The shared secret your e-commerce platform sends back on each webhook call, so SignalDoctor can verify it's really your store calling in. See [`docs/ECOMMERCE.md`](./ECOMMERCE.md). |
| `WEBHOOK_SECRETS_KEY` | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts the Slack webhook and signing webhook secrets; collector, worker and dashboard all need the same value. |
| `SIGNALDOCTOR_APP_PASSWORD` / `APP_DATABASE_URL` | The non-privileged database role the apps connect as, so Postgres row-level security applies. Required with `MULTI_PROJECT=true`; see [`docs/MULTI_PROJECT.md`](./MULTI_PROJECT.md). |
| `DASHBOARD_USERS` | Who can log in to the dashboard, as `username:hash:projectId` entries. **Required in production**: without it the dashboard answers `503`. Generate each hash with `node scripts/hash-password.mjs`. See [`docs/MULTI_PROJECT.md`](./MULTI_PROJECT.md). |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Credentials for the internal Postgres database. Pick a strong password — this is not exposed outside the Docker network, but don't leave the example value in place. |

**Never commit `.env.prod`.** It's already covered by `.gitignore`.

## 6. Configure your tracking plan: `signaldoctor.yaml`

```bash
cp signaldoctor.example.yaml signaldoctor.yaml
```

Edit `signaldoctor.yaml` to declare the events you want SignalDoctor to
monitor, and (if you're integrating an e-commerce backend) the `webhooks:`
block that maps your platform's payload fields to SignalDoctor's canonical
event. The example file ships with a working `purchase_completed` /
`lead_captured` plan and a WooCommerce webhook example — full details in
[`docs/ECOMMERCE.md`](./ECOMMERCE.md).

Both `collector` and `worker` mount this file read-only; each `WEBHOOK_SECRET_*`
env var referenced by a `webhooks:` entry must exist in `.env.prod`.

## 7. Start the stack

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

This starts all 6 services plus **Caddy**, a reverse proxy that sits in front
of `dashboard` and `collector` and automatically requests and renews an
HTTPS certificate for `SIGNALDOCTOR_DOMAIN` (via Let's Encrypt) — no manual
certificate management needed.

Give it a minute for images to build and health checks to pass, then check:

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml ps
```

## 8. Verify

```bash
curl https://track.example.com/health
```

Expect `{"ok":true}`. If it doesn't resolve yet, double check DNS has
propagated (`dig track.example.com`) and that ports 80/443 are open on the
VPS's firewall/security group — Caddy needs both to complete the HTTPS
challenge.

Open `https://track.example.com/` in a browser — that's your dashboard, now
served over HTTPS on your own domain.

## Security posture

The production compose file (`docker-compose.prod.yml`) is deliberately
locked down compared to local dev:

- **Postgres and Redis are not exposed** to the host or the public internet —
  no `ports:` mapping for either. Only the other containers on the internal
  Docker network can reach them.
- **All secrets come from environment variables** (`.env.prod`), never
  hard-coded in the compose file or committed to the repo.
- **HTTPS is enforced** — Caddy terminates TLS for every request and proxies
  internally to `dashboard` (UI) and `collector` (events + webhooks +
  `/health`) over plain HTTP inside the private Docker network. There is no
  route to reach the app services directly, bypassing Caddy, from outside the
  server.
- **The dashboard requires a login** (`DASHBOARD_USERS`, HTTP Basic over HTTPS).
  Without configured users it refuses to show any data in production.
- Webhook payloads are authenticated per-source: by the platform's HMAC
  signature when the source declares `signature:` (WooCommerce, Shopify), or by
  the `x-signaldoctor-secret` header checked against `WEBHOOK_SECRET_*`. A
  `?secret=` query parameter is refused unless the source opts in with
  `allow_query_secret: true`. A wrong or missing secret gets `401` before the
  payload becomes an event.

## Updating

To pull a new version and redeploy:

```bash
git pull
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

Postgres data persists in the `pgdata` volume across restarts and rebuilds.

New files in `db/init/` run only on an empty database. When an update adds one, apply
it to your existing database by hand; [`docs/MULTI_PROJECT.md`](./MULTI_PROJECT.md) shows
the command for `007_multi_project.sql`.

## Next steps

- [`docs/ECOMMERCE.md`](./ECOMMERCE.md) — point your store's webhook at this
  install and (optionally) wire up the browser SDK.
