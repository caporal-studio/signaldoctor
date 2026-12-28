# SignalDoctor

Open-source, self-hosted reliability layer for marketing tracking. SignalDoctor catches broken
events, duplicated conversions, lost attribution and silent tag failures before bad data reaches
your media decisions. *A Sentry for your dataLayer, pixels, events and attribution.*

- **MIT and complete.** Every feature in this repository is free to self-host on your own VM or
  Docker host. Nothing is held back for a paid tier.
- **Stack-agnostic.** You declare your own events in a YAML tracking plan. No connection to GA4,
  Ads or Meta is needed.
- **Observe, never interfere.** The browser SDK watches what your tags send. If SignalDoctor fails,
  your tags keep working.

A hosted version (SignalDoctor Cloud) is being prepared for teams that prefer not to run the
infrastructure. It runs this same code.

## What it detects

| Check | Incident | What it means |
|---|---|---|
| Contract | `missing_required_field` | An event arrived without a field your plan requires. |
| Contract over time | `field_break` | A field that used to be present started missing after a moment, such as a deploy. |
| Duplicates | `duplicate_event` | The same event fired twice from the same source. |
| Reconciliation | `reconcile_orphan_backend` | A paid order exists in the backend, but SignalDoctor observed no browser event for it. |
| Reconciliation | `reconcile_field_mismatch` | Backend and browser disagree on a field (value, currency, email...). |
| Reconciliation | `reconcile_orphan_browser` | A browser conversion with no backend order, a possible inflated conversion (opt-in). |
| Reconciliation | `reconcile_late_browser` | The browser event arrived after the window; the earlier orphan is closed and marked late. |
| Volume baseline | `volume_drop` | An event's hourly volume fell far below what is normal for that weekday and hour. |
| Destinations | `destination_missing` | For too many events, the browser no longer sent the request to an analytics tool you expect (GA4, Meta, TikTok...). |

Incidents can also be sent to Slack through a per-project incoming webhook.

## Quick start (5 minutes)

Requirements: Docker and Docker Compose.

```bash
git clone https://github.com/caporal-studio/signaldoctor.git
cd signaldoctor
docker compose up -d --build
```

- Dashboard: http://localhost:3000
- Collector health: http://localhost:8080/health

Send a test event:

```bash
curl -X POST localhost:8080/events \
  -H "Authorization: Bearer local-dev-token" \
  -H "Content-Type: application/json" \
  -d '{"event_name":"purchase_completed","event_type":"conversion","timestamp":"2026-07-07T10:00:00Z","order_id":"o1","value":249.9,"currency":"BRL"}'
```

Send it twice quickly and a `duplicate_event` incident appears in the Incident Inbox.

## Install on a site

Paste the snippet in the site's `<head>`, the same way you install a Google Analytics tag:

```html
<script>window.signaldoctor=window.signaldoctor||function(){(signaldoctor.q=signaldoctor.q||[]).push(arguments)};
signaldoctor('init',{token:'PUBLIC_TOKEN',endpoint:'https://YOUR-COLLECTOR/events'});</script>
<script async src="https://YOUR-COLLECTOR/sdk.js"></script>
```

Then report conversions, on the order confirmation page or from a GTM tag:

```js
signaldoctor('track', 'purchase_completed', { order_id: '123', value: 249.9, currency: 'BRL' });
```

The dashboard's **Install** page shows the exact snippet for each store, the webhook URLs for the
backend, and whether events are arriving. See [`docs/ECOMMERCE.md`](./docs/ECOMMERCE.md) for
order webhooks (WooCommerce, Shopify or any other platform).

## Features

- **Tracking plan in YAML or in the dashboard.** Declare events, required fields, reconciliation
  rules, monitored fields, volume monitoring and expected destinations. Editors change the plan
  in the dashboard; the collector and the worker pick it up within 15 seconds, with no restart.
- **Three detection modes** that reinforce each other: contract, backend-to-browser
  reconciliation, and an evolving volume baseline per weekday and hour.
- **Per-destination visibility.** The SDK records which analytics tools the browser sent a request
  to for each event; expected destinations raise `destination_missing` when too many are missing.
  This shows that a tag fired, not that GA4 or Meta processed or attributed the event.
- **Agnostic e-commerce webhooks** with per-source shared secrets or HMAC signatures, a
  paid-status filter and type coercion. No per-platform code.
- **Multi-project mode.** One install serves many stores, isolated by Postgres row-level
  security and a non-privileged app role.
- **Dashboard login and roles:** viewer, editor and admin.
- **Data minimization.** `privacy.browser_fields: declared` keeps only the canonical fields and the
  fields your plan names. It reduces what is stored; it does not anonymize, since page URLs and
  declared fields can still carry personal data.
- **Event discovery.** Undeclared events are recorded with their observed fields, so nothing
  arrives unnoticed.

## Documentation

| Guide | For |
|---|---|
| [`docs/INSTALL.md`](./docs/INSTALL.md) | Running locally and reading the dashboard |
| [`docs/DEPLOY.md`](./docs/DEPLOY.md) | Your own server with HTTPS |
| [`docs/ECOMMERCE.md`](./docs/ECOMMERCE.md) | Order webhooks from any store platform |
| [`docs/TRACKING_PLAN.md`](./docs/TRACKING_PLAN.md) | The YAML tracking plan, key by key |
| [`docs/MULTI_PROJECT.md`](./docs/MULTI_PROJECT.md) | Many stores in one install, login, roles, install page, alerts |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | How the pieces fit, data flow, isolation, repository layout |
| [`docs/CONFIGURATION.md`](./docs/CONFIGURATION.md) | Every environment variable |
| [`docs/gates/`](./docs/gates/) | Recorded quality gates |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Developing, testing and opening a pull request |
| [`CHANGELOG.md`](./CHANGELOG.md) | What changed, release by release |
| [`SECURITY.md`](./SECURITY.md) | Reporting a vulnerability |

## Architecture in one picture

```
Browser SDK ─┐
Backend API ─┼─> Collector (Fastify) ─> Redis queue (BullMQ) ─> Worker ─> PostgreSQL ─> Dashboard (Next.js)
Webhooks ────┘                                                    └─> Slack alerts
```

Details in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## How it is tested

- 303 unit tests across the six packages (`pnpm test`).
- End-to-end checks against a real Postgres, as the non-privileged app role
  (`scripts/e2e-multi-project.mts`, `scripts/e2e-setup-features.mts`).
- A synthetic detection gate: 1,000 simulated orders across two stores with 50 injected tracking
  breaks; all 50 detected, 0 false positives, no data leaking between stores. It is a synthetic
  test, not production traffic. See
  [`docs/gates/2026-12-27-synthetic-detection.md`](./docs/gates/2026-12-27-synthetic-detection.md).

## Roadmap

- Self-service project creation and signup.
- Retention for raw events (aggregates already expire after 30 days by default).
- Plugin system and a community library of checks.

## License

MIT, see [`LICENSE`](./LICENSE). The `enterprise/` directory is reserved and currently empty.
