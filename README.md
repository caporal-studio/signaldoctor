# SignalDoctor

Open-source, self-hosted observability and reliability layer for marketing tracking.
Detects broken events, duplicated conversions, and lost attribution before bad data
contaminates media decisions. *"A Sentry for your dataLayer, pixels, events, and attribution."*

> **Current** — three reinforcing detection modes (contract, reconciliation, evolving
> volume baseline) plus per-destination visibility. See "How it detects breakage" below.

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

## How it detects breakage — three reinforcing modes

SignalDoctor doesn't just "find orphans". It runs three independent detection logics that
reinforce each other, so a break that's invisible to one mode is caught by another. All three
are opt-in per event via the tracking plan and need no connection to GA4, Ads, or Meta.

1. **Contract / schema** — *"`add_to_cart` always had `price`; since 14:00 today, 40% arrive
   without it."* A missing required field raises `missing_required_field` immediately; declaring
   `monitor_fields` + `window_minutes` adds temporal detection (`field_break`) that spots a field
   that broke *after* a moment, grouped per time window. Factual, not statistical — no
   false-positive risk.

2. **Reconciliation** — *"A real order in the backend, no browser event."* The backend webhook is
   an independent ruler that survives a frontend break; the browser event's absence is itself the
   signal (`reconcile_orphan_backend`). A `web_originated` flag marks which events are eligible, so
   recurring/consent cases don't become false orphans. (Detailed below.)

3. **Evolving volume baseline** — *"Volume of `add_to_cart` collapsed vs. what's expected for
   Saturday 14:00."* Learns a per-(day-of-week × hour) baseline of each event's hourly volume and
   raises `volume_drop` when a closed hour falls far below expectation — but only after a slice has
   enough samples to be trustworthy (like "collect 14 days before recommending"). This catches the
   blind spot of mode 1: a tag that stopped firing *entirely* (no events to measure a field rate
   on). Configure it with `monitor_volume` per event; see the **`/volume`** dashboard.

### Per-destination visibility

The browser SDK transparently wraps `fetch`/`XHR`/`sendBeacon` — **observing, never interfering**
(if SignalDoctor fails, your tags are untouched) — to report *which* analytics tools each browser
event actually reached: GA4, Meta, TikTok, Google Ads, Pinterest. If the Meta pixel fired but the
GA4 tag failed, you see it per event on the **`/destinations`** screen. v1 shows only what was
observed (an absent destination is not, by itself, a failure — it could be adblock/consent).
With `expected_destinations` in the plan, `destination_missing` flags a tool observed on too few
of the events that could show it; see [`docs/MULTI_PROJECT.md`](./docs/MULTI_PROJECT.md) for how
the SDK pairs requests with events and what is left out of the count.

## Guides

- [`docs/INSTALL.md`](./docs/INSTALL.md) — what each of the 6 services does,
  running locally, and how to read the dashboard.
- [`docs/DEPLOY.md`](./docs/DEPLOY.md) — zero to live on your own server with
  HTTPS.
- [`docs/ECOMMERCE.md`](./docs/ECOMMERCE.md) — connect any e-commerce
  platform's order webhook (the agnostic integration guide).
- [`docs/MULTI_PROJECT.md`](./docs/MULTI_PROJECT.md) — dashboard login and serving
  many stores from one install.

## Tracking plan: make SignalDoctor agnostic to your events

You declare your own events, required fields, reconciliation rules, and per-event monitoring
(`monitor_fields`, `monitor_volume`) in a YAML **tracking plan** — no code changes needed to
monitor a new event type.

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

## Reconciliation + event discovery (details)

SignalDoctor can now catch backend↔browser gaps and mismatches for **any** event
declared in the tracking plan — not just ecommerce purchases — without connecting
to GA4, Ads, Meta, or any external platform. It's a pure event-to-event comparison,
matched by whatever `match_key` you configure:

- **Browser events** sent via the SDK default to `"source": "browser"` — no change
  needed to existing integrations.
- **Backend events**: POST your server-side confirmations to the same `/events`
  endpoint with the **backend token** (`COLLECTOR_BACKEND_TOKEN`, never shipped to a page).
  The source comes from the token: the public SDK token can't send `source=backend`
  (it gets `403`), so nobody can forge the reconciliation's source of truth. E.g.:
  ```bash
  curl -X POST localhost:8080/events \
    -H "Authorization: Bearer local-dev-backend-token" \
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

The matching, comparison, and discovery logic is covered by the worker unit test suite. The
later detection modes (field-break, volume baseline) and per-destination visibility are each
verified with live end-to-end runs against a running Docker stack, in addition to unit tests.

## Architecture

```
Browser SDK / curl / e-commerce webhook → Collector (Fastify) → Redis queue (BullMQ)
   (SDK also observes which destinations              → Worker (validate + 3 detection modes
    each event reached, non-intrusively)                 + reconciliation + discovery)
                                                          → PostgreSQL (events + incidents
                                                             + field/volume/destination stats)
                                                              → Dashboard (Next.js, 7 screens)
```

## Packages

| Path | License | Purpose |
|---|---|---|
| `packages/schema` | MIT | Canonical event contract + Zod validator |
| `packages/sdk-browser` | MIT | Observe-mode browser SDK + non-intrusive destination interceptor |
| `packages/tracking-plan` | MIT | YAML tracking plan loader + validator (events, reconcile, monitor_fields, monitor_volume) |
| `apps/collector` | MIT | Event intake API + e-commerce webhook ingestion |
| `apps/worker` | MIT | Validation + 3 detection modes (contract/reconciliation/volume) + discovery + persistence |
| `apps/dashboard` | MIT | 7 screens: incidents, events, reconciliation, discovered, field-health, volume, destinations |
| `enterprise/` | Commercial | Reserved (currently empty) |

## Roadmap

- ~~**0.2** — backend↔browser reconciliation~~ — done, see "What works now" above.
- ~~**0.3** — agnostic tracking plan (YAML), generic field reconciliation, event
  discovery~~ — done, see "Tracking plan" and "What works now" above.
- ~~**Detection modes** — web-originated eligibility, field-break (contract + temporal),
  evolving volume baseline~~ — done, see "How it detects breakage" above.
- ~~**Per-destination visibility (v1)** — observe which analytics tools each event reached~~
  — done, see "Per-destination visibility" above.
- ~~**Multi-project + dashboard login**~~ — done, see [`docs/MULTI_PROJECT.md`](./docs/MULTI_PROJECT.md).
- ~~**Setup in the dashboard**~~ — done: one-line install page, tracking-plan editing without
  restart, expected destinations + `destination_missing`, Slack alerts, viewer/editor/admin
  roles, Postgres row-level security. See [`docs/MULTI_PROJECT.md`](./docs/MULTI_PROJECT.md).
- **Next** — self-service project creation; hosted Cloud (signup, billing).
- **1.0** — plugin system, community check library, cloud, RBAC.

## License

Core is MIT. The `enterprise/` directory is reserved for commercially-licensed features.
