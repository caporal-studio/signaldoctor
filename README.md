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

- **0.2** — GA4/Ads/Meta connectors, backend↔GA4 reconciliation, reliability score, Slack alerts.
- **0.3** — decision-risk alerts, business impact, weekly executive report.
- **1.0** — plugin system, community check library, cloud, multi-project, RBAC.

## License

Core is MIT. The `enterprise/` directory is reserved for commercially-licensed features.
