# SignalDoctor

Open-source, self-hosted observability and reliability layer for marketing tracking.
Detects broken events, duplicated conversions, and lost attribution before bad data
contaminates media decisions. *"A Sentry for your dataLayer, pixels, events, and attribution."*

> **Release 0.3** — agnostic tracking plan, generalized reconciliation, event discovery.
> See the roadmap for what's next.

## Quick start (5 minutes)

Requirements: Docker + Docker Compose.

```bash
git clone <repo-url> signaldoctor
cd signaldoctor
docker compose up -d --build
```

Then:

- Dashboard → http://localhost:3000
- Collector health → http://localhost:8080/health

Send a test event:

```bash
curl -X POST localhost:8080/events \
  -H "Authorization: Bearer local-dev-token" \
  -H "Content-Type: application/json" \
  -d '{"event_name":"purchase_completed","event_type":"conversion","timestamp":"2026-07-07T10:00:00Z","order_id":"o1","value":249.9,"currency":"BRL"}'
```

Send it twice quickly and a **duplicate_event** incident appears in the Incident Inbox.

## Guides

- [`docs/INSTALL.md`](./docs/INSTALL.md) — what each of the 6 services does,
  running locally, and how to read the dashboard.
- [`docs/DEPLOY.md`](./docs/DEPLOY.md) — zero to live on your own server with
  HTTPS.
- [`docs/ECOMMERCE.md`](./docs/ECOMMERCE.md) — connect any e-commerce
  platform's order webhook (the agnostic integration guide).

## Tracking plan (0.3): make SignalDoctor agnostic to your events

By default SignalDoctor ships hard-coded for `purchase_completed`. As of 0.3 you
declare your own events, required fields, and reconciliation rules in a YAML
**tracking plan** — no code changes needed to monitor a new event type.

1. Copy `signaldoctor.example.yaml` (repo root) and edit it for your events.
2. Mount it into the `worker` container and point `TRACKING_PLAN_PATH` at it.
   `docker-compose.yml` already does this for the example plan:
   ```yaml
   worker:
     environment:
       TRACKING_PLAN_PATH: /config/signaldoctor.yaml
     volumes:
       - ./signaldoctor.example.yaml:/config/signaldoctor.yaml:ro
   ```
3. Restart the worker (`docker compose up -d --build worker`) to load the new plan.
   If the file is missing or malformed, the worker logs a warning and falls back
   to an empty plan (no required-field checks, no reconciliation) rather than
   crashing.

A plan entry looks like this:

```yaml
events:
  purchase_completed:
    required: [order_id, value, currency]
    reconcile:
      match_key: order_id
      compare:
        - { field: value, mode: numeric, tolerance: 0.01 }
        - { field: currency, mode: normalized }
  lead_captured:
    required: [lead_id, email]
    reconcile:
      match_key: lead_id
      compare:
        - { field: email, mode: normalized }
```

- `required` — fields that must be present on every occurrence of that event;
  missing ones raise a `missing_required_field` incident.
- `reconcile.match_key` — the field used to pair a backend-sourced event with its
  browser-sourced counterpart (any event can be reconciled this way now, not just
  purchases — e.g. `lead_captured` matched by `lead_id`).
- `reconcile.compare` — per-field comparison rules, each with a `mode`:
  - **`exact`** — values must match byte-for-byte.
  - **`numeric`** — values are parsed as numbers and compared within an optional
    `tolerance` (e.g. `value` within `0.01`), so floating-point noise doesn't
    trigger false mismatches.
  - **`normalized`** — values are trimmed and lowercased before comparing, so
    `Alice@Example.com` and `alice@example.com` are treated as equal.

## What works now (0.3): agnostic reconciliation + event discovery

SignalDoctor can now catch backend↔browser gaps and mismatches for **any** event
declared in the tracking plan — not just ecommerce purchases — without connecting
to GA4, Ads, Meta, or any external platform. It's a pure event-to-event comparison,
matched by whatever `match_key` you configure:

- **Browser events** sent via the SDK default to `"source": "browser"` — no change
  needed to existing integrations.
- **Backend events**: POST your server-side confirmations to the same `/events`
  endpoint with `"source": "backend"`, e.g.:
  ```bash
  curl -X POST localhost:8080/events \
    -H "Authorization: Bearer local-dev-token" \
    -H "Content-Type: application/json" \
    -d '{"event_name":"purchase_completed","event_type":"conversion","timestamp":"2026-07-08T10:00:00Z","order_id":"o1","value":249.9,"currency":"BRL","source":"backend"}'
  ```
- The **Reconciliation Engine** matches both sides by the event's `match_key` as
  events arrive, plus a periodic sweep that flags orphans once a configurable
  window elapses (`project_settings.reconciliation_window_minutes`). It detects:
  - `reconcile_orphan_backend` — a real backend event with no matching browser
    event (GA4/pixel likely missed it).
  - `reconcile_field_mismatch` — both sides present but one or more compared
    fields diverge per their configured mode (e.g. wrong `value`, or a different
    `email` after normalization).
  - `reconcile_orphan_browser` — a browser event with no matching backend event
    (possible inflated conversion). This check only fires when
    `project_settings.backend_is_source_of_truth = true`, to avoid false positives
    on installs that don't have backend data for that event.
- Results show up as incidents in the Incident Inbox and on the dedicated
  **`/reconciliation`** dashboard screen (matched / orphan / mismatch per record,
  plus a summary). Install stays "magic": no OAuth, no BigQuery, just two POSTs
  to the same endpoint.
- SignalDoctor also ingests **raw e-commerce webhooks** directly — point your
  store's order webhook at `/ingest/webhook/<source>` and declare a
  `webhooks:` map in `signaldoctor.yaml` translating that platform's JSON
  fields to a canonical event. No per-platform code: the same recipe works
  for WooCommerce, Shopify, or any other platform, only the field paths
  change. See [`docs/ECOMMERCE.md`](./docs/ECOMMERCE.md).

### Discovered Events

Any event that arrives but isn't declared in the tracking plan is recorded
(event name, count, union of observed fields, last seen) instead of silently
ignored. The **`/discovered`** dashboard screen lists these so you can see what's
actually flowing through your stack and copy the ones worth monitoring into your
YAML plan.

The matching, comparison, and discovery logic is covered by the worker unit test
suite; live end-to-end verification against a running Docker stack for this
release is still pending (tracked for the next pass, same as prior releases).

## Architecture (0.1)

```
Browser SDK / curl → Collector (Fastify) → Redis queue (BullMQ)
                                              → Worker (schema validate + checks)
                                                  → PostgreSQL (events + incidents)
                                                      → Dashboard (Next.js)
```

## Packages

| Path | License | Purpose |
|---|---|---|
| `packages/schema` | MIT | Canonical event contract + Zod validator |
| `packages/sdk-browser` | MIT | Minimal observe-mode browser SDK |
| `packages/tracking-plan` | MIT | YAML tracking plan loader + validator (agnostic events/reconcile config) |
| `apps/collector` | MIT | Event intake API |
| `apps/worker` | MIT | Validation + checks + reconciliation + discovery + persistence |
| `apps/dashboard` | MIT | Event timeline, incident inbox, reconciliation + discovered events screens |
| `enterprise/` | Commercial | Reserved (empty in 0.1) |

## Roadmap

- ~~**0.2** — backend↔browser reconciliation~~ — done, see "What works now" above.
- ~~**0.3** — agnostic tracking plan (YAML), generic field reconciliation, event
  discovery~~ — done, see "Tracking plan" and "What works now" above.
- **0.4** — tracking plan editing UI (no more hand-edited YAML + restart), multi-project
  support, robust auth, Slack alerts, gclid-loss check (requires in-session gclid
  propagation tracking).
- **1.0** — plugin system, community check library, cloud, RBAC.

## License

Core is MIT. The `enterprise/` directory is reserved for commercially-licensed features.
