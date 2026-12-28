# Tracking plan reference

The tracking plan is a YAML file (or, in multi-project mode, a plan saved in the dashboard) that
tells SignalDoctor which events exist, what each must carry, and how to check them. Every key
below is validated when the plan loads:

- A plan file that is missing or invalid is logged as a warning and replaced by an empty plan
  (no checks) instead of crashing the service.
- A plan saved in the dashboard is checked before it is saved, and an invalid one is refused
  with the reason. If a stored plan stops validating, the services fall back to the file plan;
  if the database is briefly unreachable, they keep the last good copy.

Start from [`signaldoctor.example.yaml`](../signaldoctor.example.yaml).

## Where the plan comes from

In order of preference, for each project:

1. The plan an editor saved on the dashboard's **Tracking plan** page. The collector and the
   worker reload it every `PLAN_REFRESH_MS` (15 s by default), with no restart. This needs
   `DATABASE_URL` on the collector, which the production compose file passes.
2. In multi-project mode, the file `TRACKING_PLAN_DIR/<projectId>.yaml`.
3. The file at `TRACKING_PLAN_PATH`, read when the service starts.

A plan saved in the dashboard is limited to 64 KB, and every `secret_env` in it must start with
`WEBHOOK_SECRET_`, so a plan can never point a webhook at another environment variable.

## Top level

```yaml
events: {}     # event name -> event spec
webhooks: {}   # source name -> webhook spec
privacy:       # optional
  browser_fields: all   # all | declared
```

## `events.<name>`

| Key | Type | Default | Effect |
|---|---|---|---|
| `required` | list of field names | none | Each occurrence missing one raises `missing_required_field`. |
| `reconcile` | object | none | Pairs backend and browser copies of this event (below). |
| `monitor_fields` | list | none | Watches the missing rate of fields over time (below). |
| `window_minutes` | integer | `15` | Window size for `monitor_fields`. |
| `monitor_volume` | object | none | Learns the normal hourly volume and flags drops (below). |
| `expected_destinations` | object | none | Analytics tools the browser must send this event to (below). |

### `reconcile`

| Key | Type | Default | Effect |
|---|---|---|---|
| `match_key` | field name | required | Field that pairs the backend and browser copies, such as `order_id`. |
| `web_originated` | boolean | `false` | Only events marked `true` can raise `reconcile_orphan_backend`, so recurring charges or orders placed outside the site do not become false orphans. |
| `compare` | list of `{field, mode, tolerance?}` | `[]` | Fields that must agree. `mode`: `exact`, `numeric` (within `tolerance`) or `normalized` (trimmed and lowercased). Disagreement raises `reconcile_field_mismatch`. |

The reconciliation window (60 minutes by default) and whether a browser event without a backend
order counts as `reconcile_orphan_browser` are project settings
(`project_settings.reconciliation_window_minutes`, `project_settings.backend_is_source_of_truth`).

### `monitor_fields`

```yaml
monitor_fields:
  - { field: price, max_missing_rate: 0.1 }
```

A closed window raises `field_break` when the field's missing rate is above `max_missing_rate`
(default `0.1`) and at least doubled from the previous window (`FIELD_JUMP_FACTOR`), with at
least 30 events in the window (`FIELD_MIN_VOLUME`).

### `monitor_volume`

```yaml
monitor_volume: { min_samples: 2, drop_threshold: 0.4 }
```

The worker keeps an average count per weekday and hour. Once a slot has `min_samples` weeks of
history (default `2`), a closed hour below `drop_threshold` times the average (default `0.4`, so
under 40% of normal) raises `volume_drop`.

### `expected_destinations`

```yaml
expected_destinations: { destinations: [ga4, meta], max_missing_rate: 0.3, min_events: 20 }
```

`destinations` is any of `ga4`, `meta`, `tiktok`, `google_ads`, `pinterest`. For each closed hour
with at least `min_events` browser events, a destination missing from more than
`max_missing_rate` of them raises `destination_missing`. A missing destination alone is not a
failure (ad blockers and consent remove some), which is why it works on rates.

"Observed" means the browser sent the request to that tool around the event. It does not show
that GA4 or Meta received, processed or attributed it.

How the SDK pairs a request with an event: `track()` sends the event at once with a random
`event_id`, then looks at the analytics requests fired 2 seconds before and after it. A request
that carries an order id (GA4 `transaction_id`, Meta `order_id`) counts only for the event with
that same `order_id`. A request without one counts only when no other event of the same kind
could own it; otherwise the destination is unknown for those events, never missing. Four seconds
after `track()` the SDK sends one complement with the result (a partial one by beacon if the
page closes first). Events whose result is unknown, or whose complement never arrives, are left
out of the count, and an hour is judged a couple of minutes after its last complement could
arrive. Details in [`MULTI_PROJECT.md`](./MULTI_PROJECT.md).

## `webhooks.<source>`

```yaml
webhooks:
  woocommerce:
    secret_env: WEBHOOK_SECRET_WOOCOMMERCE
    event_name: purchase_completed
    signature: { header: x-wc-webhook-signature, encoding: base64 }
    accept_when: { path: status, in: [processing, completed] }
    map: { order_id: id, value: total, currency: currency }
```

| Key | Type | Default | Effect |
|---|---|---|---|
| `secret_env` | env var name | required | Where the source's secret lives. In multi-project mode the secret is stored per project instead. |
| `event_name` | string | required | Canonical event created from each accepted payload. |
| `map` | canonical field -> dotted path | `{}` | Copies payload fields into the event. Only scalars are copied. `order_id` and `currency` become strings and a decimal-string `value` becomes a number. |
| `signature` | `{header, algorithm, encoding}` | none | Checks the platform's HMAC-SHA256 of the raw body instead of a shared secret. `encoding`: `base64` (default) or `hex`. |
| `accept_when` | `{path, in}` | none | Only payloads whose field at `path` is one of `in` become events; others get `200 ignored`, so the platform does not retry. |
| `allow_query_secret` | boolean | `false` | Accepts `?secret=` in the URL. Off by default because URLs end up in logs. |

## `privacy.browser_fields`

`all` (default) keeps every field a browser event carries. `declared` keeps only the canonical
fields (such as `page_url`, `referrer`, UTM parameters and click IDs) plus the fields the plan
names for that event (`required`, `match_key`, `compare`, `monitor_fields`). It is data
minimization, not anonymization: a page URL or a declared field such as `email` can still carry
personal data, so declare only what each check needs. Backend events are already reduced to the
webhook `map`.
