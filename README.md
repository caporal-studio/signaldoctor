# SignalDoctor

Open-source, self-hosted observability and reliability layer for marketing tracking.
Detects broken events, duplicated conversions, and lost attribution before bad data
contaminates media decisions. *"A Sentry for your dataLayer, pixels, events, and attribution."*

> **Release 0.1** — minimal end-to-end vertical slice. See the roadmap for what's next.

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

## What works now (0.2): backend↔browser reconciliation

SignalDoctor can now catch conversions that your backend recorded but the browser
never fired (or vice versa) — without connecting to GA4, Ads, Meta, or any external
platform. It's a pure event-to-event comparison, matched by `order_id`:

- **Browser events** sent via the SDK default to `"source": "browser"` — no change
  needed to existing integrations.
- **Backend events**: POST your server-side order confirmations to the same
  `/events` endpoint with `"source": "backend"`, e.g.:
  ```bash
  curl -X POST localhost:8080/events \
    -H "Authorization: Bearer local-dev-token" \
    -H "Content-Type: application/json" \
    -d '{"event_name":"purchase_completed","event_type":"conversion","timestamp":"2026-07-08T10:00:00Z","order_id":"o1","value":249.9,"currency":"BRL","source":"backend"}'
  ```
- The **Reconciliation Engine** matches both sides by `order_id` as events arrive,
  plus a periodic sweep that flags orphans once a configurable window elapses
  (`project_settings.reconciliation_window_minutes`). It detects:
  - `reconcile_orphan_backend` — a real order with no matching browser event (GA4/pixel
    likely missed the conversion).
  - `reconcile_value_mismatch` — both sides present but different `value` (wrong ROAS).
  - `reconcile_orphan_browser` — a browser event with no matching backend order
    (possible inflated conversion). This check only fires when
    `project_settings.backend_is_source_of_truth = true`, to avoid false positives
    on installs that don't have backend order data.
- Results show up as incidents in the Incident Inbox and on the dedicated
  **`/reconciliation`** dashboard screen (matched / orphan / mismatch per order,
  plus a summary). Install stays "magic": no OAuth, no BigQuery, just two POSTs
  to the same endpoint.

The matching logic is covered by the worker unit test suite; live end-to-end
verification against a running stack is still pending for this release.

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
| `apps/collector` | MIT | Event intake API |
| `apps/worker` | MIT | Validation + checks + persistence |
| `apps/dashboard` | MIT | Event timeline + incident inbox |
| `enterprise/` | Commercial | Reserved (empty in 0.1) |

## Roadmap

- ~~**0.2** — backend↔browser reconciliation~~ — done, see "What works now" above.
- **0.3** — gclid-loss check (requires in-session gclid propagation tracking), optional
  external GA4 reconciliation via a BigQuery export add-on, Slack alerts.
- **1.0** — plugin system, community check library, cloud, multi-project, RBAC.

## License

Core is MIT. The `enterprise/` directory is reserved for commercially-licensed features.
