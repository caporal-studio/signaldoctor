# E-commerce integration

This is the core guide: how to connect any e-commerce platform to
SignalDoctor. The integration is **agnostic** — there's no per-platform code
in SignalDoctor, just one generic webhook recipe plus a declarative field map
you write in YAML. The same recipe works for WooCommerce, Shopify,
Nuvemshop/Tray, or anything else that can fire an outgoing webhook — only the
field names in the map change.

## 1. The model: webhook = truth, browser = optional

Most analytics setups have exactly one source of conversion data: whatever
the browser (GA4, a pixel, GTM) managed to send. If that pipe breaks — an ad
blocker, a bad deploy, a consent banner eating the tag, a slow page that
never fires the trigger — the tool simply doesn't know a sale happened. It's
blind to its own failures.

SignalDoctor is built around a second, independent source: your store's own
**backend order webhook**, the notification your e-commerce platform fires
server-side the instant an order is created or paid. That signal doesn't
depend on JavaScript, browsers, or your tag manager — it's the platform's own
database telling you "this order exists." That makes it the **ruler**: a
source of truth that's still correct even when your entire frontend tracking
layer is broken.

The **browser side is optional** — it's the thing SignalDoctor *measures*,
not something it depends on to know what happened. If you wire up only the
backend webhook, SignalDoctor already knows every order that occurred. If you
also wire up the browser SDK, SignalDoctor can compare the two and tell you
exactly where they diverge. A missing browser event, next to a real backend
order, isn't a gap in SignalDoctor's data — it *is* the finding: the
browser tag that reports to SignalDoctor did not fire for a real conversion. It
is strong evidence that the other tags on the same page failed too, but it does
not prove what GA4 or Meta recorded.

| Side | Required? | What it proves |
|---|---|---|
| Backend webhook | Yes | The order really happened — independent of any frontend code. |
| Browser SDK (GTM) | No | Whether your frontend tracking actually captured that same order. |

## 2. Backend (required): point your store's webhook at SignalDoctor

### The generic recipe

Every e-commerce platform has some form of "outgoing webhook" or
"notification" you can configure for an order event (usually "order
created," "order paid," or "checkout completed"). Set it to call:

```
https://track.example.com/ingest/webhook/<source>
```

with an HTTP header:

```
x-signaldoctor-secret: <your secret>
```

- `<source>` is a short name you choose (e.g. `woocommerce`, `shopify`,
  `nuvemshop`) — it identifies which entry in your `webhooks:` map to use.
- `<your secret>` is a random string only your store and your SignalDoctor
  install know, so nobody else can post fake orders to your endpoint.
- **Platforms that sign their webhooks** (WooCommerce, Shopify) don't send the
  secret at all: they send an HMAC of the body. Declare `signature:` for that
  source (below) and SignalDoctor checks the signature instead of the header.
- **Query-string secrets** (`?secret=<your secret>`) are refused by default,
  because URLs are written to access logs. If your platform can neither set a
  header nor sign, opt in per source with `allow_query_secret: true`.

The endpoint responds `202 Accepted` once the payload is validated and
queued, `200` with `{"status":"ignored"}` when `accept_when` filters the order
out (so the platform doesn't retry), `401` if the secret or signature doesn't
match, or `422` if the mapped fields don't form a valid event (see below).

### Declare the mapping in `signaldoctor.yaml`

SignalDoctor doesn't know the shape of WooCommerce's or Shopify's JSON out of
the box — you tell it, with a `webhooks:` block. Each entry names a source,
the environment variable holding its secret, which canonical event it
produces, and a `map` from canonical field → dotted path into the platform's
raw payload:

```yaml
webhooks:
  woocommerce:
    secret_env: WEBHOOK_SECRET_WOOCOMMERCE
    event_name: purchase_completed
    map:
      order_id: "id"
      value: "total"
      currency: "currency"
      email: "billing.email"
```

- `secret_env` names the environment variable (set in `.env.prod`, see
  [`docs/DEPLOY.md`](./DEPLOY.md)) holding the shared secret for this source.
  Never hard-code the secret in the YAML file itself.
- `event_name` is the canonical event this webhook produces — typically
  `purchase_completed`, matching an entry under `events:` in the same file so
  it gets validated and reconciled like any other event.
- `map` pairs each canonical field (`order_id`, `value`, `currency`, `email`,
  …) with a **dotted path** into the incoming JSON body. `"billing.email"`
  means "look at `payload.billing.email`." Only fields present in the payload
  at that path get copied; everything else is left out. `order_id` and
  `currency` are converted to text and a plain decimal `value` (`"100.00"`) to a
  number, because platforms such as WooCommerce send them that way; anything
  else (`"1.234,56"`) is refused with `422` rather than guessed.
- `signature` (optional) checks the platform's HMAC-SHA256 of the raw body:
  `header` is where the platform puts it, `encoding` is `base64` (WooCommerce
  `x-wc-webhook-signature`, Shopify `x-shopify-hmac-sha256`) or `hex`. Paste the
  same secret into the platform's webhook "Secret" field.
- `accept_when` (optional) keeps only payloads whose field at `path` is one of
  `in`, e.g. paid WooCommerce statuses `[processing, completed]`. Repeated
  deliveries for the same order with a new status are not raised as duplicates.

This same YAML file also holds your `events:` tracking plan (see the root
`signaldoctor.example.yaml` and [`docs/INSTALL.md`](./INSTALL.md)) — the
`webhooks:` block just adds ingestion sources on top of it.

### How to learn a platform's field paths

Every platform's webhook payload has a different shape. To figure out the
paths for `map`:

1. **Trigger one real webhook** from your platform's admin (most platforms
   have a "send test webhook" or you can just place a real test order) with
   the endpoint already pointed at SignalDoctor.
2. **Inspect the raw payload.** If it doesn't validate against your map yet
   (missing required fields), it still gets recorded — check the
   **Discovered Events** screen in the dashboard (`/discovered`), which shows
   the union of fields SignalDoctor has actually observed for any event name
   it wasn't expecting. That tells you what's available to map.
   Alternatively, temporarily log the raw request body on your platform's
   side (most webhook tools have a delivery log/history you can inspect
   directly, e.g. WooCommerce's webhook delivery logs).
3. **Update `map`** with the dotted paths you found, restart the affected
   services (`docker compose ... up -d --build collector worker` in
   production), and send another test order to confirm it now appears
   correctly on the Event Timeline.

### Platform pointers

The recipe is identical across platforms — only the field paths differ.
These are starting points, not exhaustive guides:

| Platform | Where to create the webhook |
|---|---|
| **WooCommerce** | WordPress admin → **WooCommerce → Settings → Advanced → Webhooks** → Add webhook, topic "Order created" or "Order updated", delivery URL = your `/ingest/webhook/woocommerce` endpoint. |
| **Shopify** | Admin → **Settings → Notifications → Webhooks** → Create webhook, event "Order creation" or "Order payment". Shopify requires a **publicly reachable HTTPS URL** — this only works against a deployed install (see [`docs/DEPLOY.md`](./DEPLOY.md)), not `localhost`. |
| **Nuvemshop / Tray** | Configured via each platform's developer/app webhook settings (subscribe to an order-created/paid event and set the delivery URL). Field paths will differ from WooCommerce/Shopify — inspect a real payload as above. |

## 3. Browser (optional): the SDK via GTM

If you also want to know whether the *frontend* captured the purchase (and
with which `gclid`/UTM attribution), install the browser SDK like Google
Analytics. The dashboard's **Install** page shows these snippets filled in
with your project's public token.

In the `<head>` of every page:

```html
<script>
window.signaldoctor=window.signaldoctor||function(){(signaldoctor.q=signaldoctor.q||[]).push(arguments)};
signaldoctor('init',{token:"<public token>",endpoint:"https://track.example.com/events"});
</script>
<script async src="https://track.example.com/sdk.js"></script>
```

On the order confirmation page (or a GTM custom HTML tag firing there):

```html
<script>
signaldoctor('track','purchase_completed',{
  order_id: '{{Order ID}}',
  value: {{Order Value}},
  currency: 'BRL'
});
</script>
```

Calls made before `sdk.js` loads are queued and replayed. The collector
serves `sdk.js` and answers CORS on `/events`, so the store's own domain can
send events to it. The public token can only send browser events.

The SDK automatically reads `utm_source`, `utm_medium`, `utm_campaign`,
`gclid`, `fbclid`, and `ttclid` off the current page URL and attaches them to
the event, and tags it `source: "browser"` — no extra configuration needed.
It's fire-and-forget: nothing on your site depends on SignalDoctor being up.

**If this side is missing entirely, SignalDoctor still works.** It already
knows the sale happened from the backend webhook; it just won't have
attribution data (UTMs/`gclid`) for that order, and it will flag the missing
browser event as the gap it is — which is the point.

## 4. Verify: place a test order

Once the backend webhook (and, optionally, the browser SDK) are wired up:

1. **Place a test order** on your store — a real checkout, or your
   platform's "send test webhook" feature if it has one.
2. **Watch it appear on the Event Timeline** (`/events` in the dashboard) —
   you should see a `purchase_completed` event land within a couple of
   seconds, with `source: backend`.
3. **Check the Reconciliation screen** (`/reconciliation`) — a new row keyed
   by your `match_key` (typically `order_id`) shows up.
4. **Two outcomes, both informative:**
   - If you also fired the browser SDK for the same order, the row shows
     **matched** (or **field_mismatch** if e.g. the value or currency
     differs between the two sides — worth investigating, that's a real
     discrepancy).
   - If you skipped the browser side (or it's broken), the row shows
     **orphan_backend**, and a `reconcile_orphan_backend` incident appears in
     the Incident Inbox. This is the payoff of the whole model: SignalDoctor
     knows — independently, from the store's own backend — that this order
     is real, and is telling you your frontend tracking didn't see it. A
     tool that only reads the browser side could never produce this
     incident, because it would have no idea the order existed at all.

## Related guides

- [`docs/INSTALL.md`](./INSTALL.md) — running SignalDoctor locally, reading
  the dashboard.
- [`docs/DEPLOY.md`](./DEPLOY.md) — getting a public HTTPS URL your
  e-commerce platform can actually deliver webhooks to.
