# Changelog

All notable changes to SignalDoctor. No release has been tagged yet, so entries are grouped by
the milestones merged into `main`, newest first, plus the work not yet merged under
"Unreleased". The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased (branch `claude/multi-project-auth`, December 2026)

### Added
- Multi-project mode: one install serves many stores, each with its own public token, backend
  token and webhook secrets; per-project webhook route `/ingest/:projectId/webhook/:source`.
- Dashboard login (HTTP Basic, PBKDF2 hashes) with viewer, editor and admin roles.
- Postgres row-level security on every data table and a non-privileged `signaldoctor_app` role;
  the worker refuses a role that bypasses it in multi-project production mode.
- One-line browser install: `/sdk.js` loader with a call queue, and CORS on `/events`.
- Install page with the snippet, webhook URLs and a live check of arriving events.
- Tracking plan editing in the dashboard, with history, picked up without a restart.
- Expected destinations per event and the `destination_missing` incident.
- Slack alerts through a per-project incoming webhook, stored encrypted, sent once with retries.
- WooCommerce-grade webhooks: HMAC signature check, `accept_when` paid-status filter, type
  coercion of `order_id`, `value` and `currency`.
- `privacy.browser_fields: declared` drops undeclared browser fields before storage (data
  minimization; canonical and declared fields are kept).
- `reconcile_late_browser`: a browser event that arrives after the window closes the earlier
  orphan and is reported as late.
- End-to-end scripts against a real Postgres and a recorded synthetic detection gate
  (50 of 50 absent orders detected, 0 false positives, no leakage between two stores).

### Fixed
- The event source now comes from the credential, never from the request body.
- The duplicate check compares only events of the same source and name.
- The SDK correlates `purchase_completed` with the GA4 and Meta purchase hits.
- Destination correlation: the event goes out at once with an `event_id`, and a complement sent
  after a short window lists the tools observed, so a tag that fires after `track()` is counted.
  Ambiguous or incomplete results are left out of `destination_missing` instead of counting as
  missing. Existing databases need `db/init/014_destination_events.sql`.
- Production compose runs every app service with `NODE_ENV=production` and `MULTI_PROJECT`.

## Dashboard redesign (2026-07-15)

### Changed
- New design system with light and dark themes, sidebar navigation, and every screen rebuilt on
  shared components (page header, data table, cards, status pills).

## Per-destination visibility (2026-07-13)

### Added
- Browser SDK interceptor for `fetch`, XHR and `sendBeacon` that records which analytics
  destinations the browser sent each event to, without changing the requests.
- Hourly per-destination aggregates and the Destinations screen.

## Detection modes (2026-07-11 to 2026-07-12)

### Added
- `web_originated` flag so only site-originated events can become backend orphans.
- `monitor_fields` and the `field_break` incident (field missing rate over time windows), with
  the Field Health screen.
- `monitor_volume` and the `volume_drop` incident (baseline per weekday and hour), with the
  Volume screen.

## Hardening (2026-07-09)

### Security
- The collector refuses to start in production with an unset or development token.
- Constant-time secret comparison; webhook maps copy scalar values only.

## 0.3: agnostic tracking plan and webhooks (2026-07-08)

### Added
- YAML tracking plan: required fields, configurable `match_key`, per-field comparison modes
  (`exact`, `numeric`, `normalized`).
- Discovery of undeclared events with their observed fields.
- Agnostic e-commerce webhook intake `/ingest/webhook/:source` with a per-source secret and
  field map.
- Production compose with Caddy and HTTPS; install, deploy and e-commerce guides.

## 0.2: backend-to-browser reconciliation (2026-07-08)

### Added
- `source` field (`browser` or `backend`) and the reconciliation engine: orphan backend, field
  mismatch and orphan browser, with a periodic sweep and the Reconciliation screen.

## 0.1: first version (2026-07-07)

### Added
- Canonical event schema, collector with token auth, Redis queue, worker with
  `missing_required_field` and `duplicate_event` checks, Postgres schema with partitioned
  events, observe-mode browser SDK, dashboard with Event Timeline and Incident Inbox, Docker
  Compose stack, MIT license.
