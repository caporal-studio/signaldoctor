# Install & run locally

This guide gets SignalDoctor running on your own machine in a few minutes, and
explains what you're actually looking at once it's up. No prior DevOps
experience required — just Docker.

## Requirements

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose (bundled
  with Docker Desktop, or `docker-compose-plugin` on Linux).
- That's it. No database, no Node.js, no Redis to install by hand — everything
  runs inside containers.

## What you're starting: 6 pieces

SignalDoctor is a small stack of Docker services that work together. In plain
language:

| Service | What it is | What it does |
|---|---|---|
| `postgres` | The database | Stores every event and every incident SignalDoctor detects. |
| `pgdata` | A storage volume (not a running service) | Where Postgres keeps its files on disk, so your data survives restarts. |
| `redis` | A queue | Buffers incoming events. If a burst of traffic arrives, nothing gets dropped — it waits in line for the worker. |
| `collector` | The intake API (port `8080`) | The public door. Receives events from the browser SDK and e-commerce webhooks, checks they're well-formed, and drops them on the queue. |
| `worker` | The diagnostics engine | Pulls jobs off the queue, validates them against your tracking plan, runs the checks (duplicates, missing fields, reconciliation), and writes events/incidents to Postgres. |
| `dashboard` | The UI (port `3000`) | Where you read what's happening: Incident Inbox, Event Timeline, Reconciliation, Discovered Events. |

None of these need to be understood individually to use SignalDoctor — but
knowing the collector only *receives and queues*, and the worker is the piece
that actually *thinks*, helps when something looks slow: check the queue and
the worker logs, not the dashboard.

## Run it

```bash
git clone <repo-url> signaldoctor
cd signaldoctor
docker compose up -d --build
```

This builds and starts all 6 pieces. First run takes a minute or two (image
builds); afterwards `docker compose up -d` is seconds.

Check everything came up:

```bash
docker compose ps
```

All services should show as `running` (postgres/redis as `healthy` once their
health checks pass).

## Where to look

- **Dashboard** → http://localhost:3000
- **Collector health check** → http://localhost:8080/health (should return
  `{"ok":true}`)

## Send a test event

The collector's `/events` endpoint accepts a Bearer token. In local dev, the
token is `local-dev-token` (set in `docker-compose.yml`):

```bash
curl -X POST localhost:8080/events \
  -H "Authorization: Bearer local-dev-token" \
  -H "Content-Type: application/json" \
  -d '{"event_name":"purchase_completed","event_type":"conversion","timestamp":"2026-07-07T10:00:00Z","order_id":"o1","value":249.9,"currency":"BRL"}'
```

You should get back `202 {"status":"accepted"}`. Refresh the dashboard's
Event Timeline and you'll see it land within a second or two (it goes
collector → Redis queue → worker → Postgres → dashboard).

Send the exact same request a second time right away and a **duplicate_event**
incident appears in the Incident Inbox — that's the worker catching the same
event fired twice, one of the most common real-world tracking bugs (double
`gtag`/dataLayer pushes, retried webhooks, etc.).

## Reading the dashboard

- **Incident Inbox** (`/incidents`) — the list of things SignalDoctor thinks
  are wrong: duplicate events, missing required fields, reconciliation gaps.
  Each incident shows a title, the check that raised it, its status, when it
  was last seen, and a JSON evidence block with the specifics (which event,
  which field, which values).
- **Event Timeline** (`/events`) — the raw feed of every event SignalDoctor
  has received, in order, with its `order_id` (when present) and when it
  arrived. This is your ground truth for "did the event actually show up."
- **Reconciliation** (`/reconciliation`) — for events declared with a
  `reconcile` rule in your tracking plan (see the root `signaldoctor.example.yaml`),
  this screen pairs the backend-sourced and browser-sourced copies of the same
  event by their `match_key` and shows whether they matched, whether one side
  is missing (orphan), or whether their compared fields disagree (mismatch).
  A summary line at the top gives you the counts at a glance.
- **Discovered Events** (`/discovered`) — anything that arrives but *isn't*
  declared in your tracking plan yet. Instead of silently dropping it,
  SignalDoctor records the event name, how many times it showed up, and the
  union of fields it carried, so you can see what's actually flowing through
  your stack and copy the useful ones into your YAML plan.
- **Field Health** (`/field-health`) — for fields listed in `monitor_fields`, the missing rate
  per time window, where a `field_break` shows up as a jump.
- **Volume** (`/volume`) — hourly counts next to the learned baseline for each weekday and
  hour, with drops highlighted.
- **Destinations** (`/destinations`) — which analytics tools (GA4, Meta, TikTok, Google Ads,
  Pinterest) the browser sent a request to for each event, as observed by the SDK. It shows
  that the tag fired, not that the tool processed the event.
- **Tracking plan** (`/plan`) — the plan in use; editors and admins can edit it here, with
  history, and the services pick it up without a restart.
- **Install** (`/install`) — the one-line snippet for the site, the webhook URLs, and whether
  events are arriving.
- **Alerts** (`/alerts`) — the Slack incoming webhook and the minimum severity to send
  (`medium`, `high` or `critical`); admins only.

Every incident type is listed in the [README](../README.md#what-it-detects), and every plan key
in [TRACKING_PLAN.md](./TRACKING_PLAN.md).

## The 3-source model: why this isn't just another GA4

Most tracking tools — GA4, ad-platform pixels, most "analytics" dashboards —
only see one side of a conversion: whatever the browser or app managed to
send them. If a browser event never fires (an ad blocker, a broken deploy, a
consent-mode change, a race condition on a slow page), the tool has no way to
know a sale happened at all. It's blind to its own blind spot.

SignalDoctor is built around a second, independent source: your e-commerce
platform's own **backend order webhook** — the notification it fires
server-side the moment an order is created or paid. That webhook doesn't
depend on the customer's browser, JavaScript, ad blockers, or your GTM
container; it's the store's own system telling you "this order exists." That
makes it the **ruler** — a source of truth that survives even if your entire
frontend tracking layer is broken.

The browser/GTM side, by contrast, is treated as the **fragile signal being
measured**, not something depended on. When SignalDoctor sees a backend
webhook for an order but no matching browser event ever arrives, that
*absence* is itself the diagnosis: the sale really happened, but no browser
event reached SignalDoctor for it. That's the `reconcile_orphan_backend`
incident. It points to a frontend tracking failure on that order, backed by an
independent witness; it does not by itself prove what GA4 or your pixels
recorded, which SignalDoctor does not read. See
[`docs/ECOMMERCE.md`](./ECOMMERCE.md) for how to wire this up end to end.

## Next steps

- [`docs/DEPLOY.md`](./DEPLOY.md) — put SignalDoctor on a real server with
  HTTPS, so it can receive real webhooks and real traffic.
- [`docs/ECOMMERCE.md`](./ECOMMERCE.md) — connect your store's order webhook
  and (optionally) the browser SDK.
