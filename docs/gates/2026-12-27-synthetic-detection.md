# Synthetic detection gate: PASSED

- Code: commit b6b7016, seed 20261227, run 2026-12-27T18:24:46.094Z
- Setup: 2 stores × 500 paid WooCommerce orders (HMAC-signed webhooks), order ids 1001–1500 in both stores; per store 25 absent, 25 delayed, 450 complete; reconciliation window 2 min (shortened from 60 so the run takes minutes; the logic is the same)
- Database role during the run: signaldoctor_app (no superuser, no BYPASSRLS; row-level security on)
- Phase 1 ingestion: 6.2 s; delayed browser events arrived 20.3–25.9 s after their order

## Detection (absent browser event = positive)

| Store | TP | FN | FP | TN | Other incidents |
|---|---|---|---|---|---|
| loja_a | 25 | 0 | 0 | 475 | none |
| loja_b | 25 | 0 | 0 | 475 | none |
| total | 50 | 0 | 0 | 950 | |

## Criteria

- PASS absent orders detected after the window: 50/50 (need ≥ 48)
- PASS false alarms among the 950 non-absent orders: 0 (need ≤ 9)
- PASS absence alerts before the window: sweep before the window raised 0, alerts timed before their window 0 (need 0)
- PASS delayed events really delayed and inside the window (20 s ≤ delay < 120 s)
- PASS zero leakage between stores:
  - PASS webhook signed with A secret on B URL -> 401
  - PASS webhook with random secret -> 401
  - PASS webhook with shared-secret header instead of signature -> 401
  - PASS random bearer token -> 401
  - PASS public token claiming source=backend -> 403
  - PASS B backend token cannot reach A (event lands in B only)
  - PASS loja_a: dashboard orphans are exactly its own absent orders
  - PASS loja_a: none of the other store's absent orders appear
  - PASS loja_a: reconciliation counts only its own 500 orders
  - PASS loja_b: dashboard orphans are exactly its own absent orders
  - PASS loja_b: none of the other store's absent orders appear
  - PASS loja_b: reconciliation counts only its own 500 orders
  - PASS undeclared browser field (cpf) never stored
  - PASS app role without a project scope sees no rows

Scope: "detected" means SignalDoctor observed no browser event for a paid backend order within the window. It does not show attribution loss or processing inside GA4 or Meta.

## Reproduce

```bash
# empty database with db/init applied, plus the app role (db/init/roles/app_role.sql)
pnpm --filter @signaldoctor/schema --filter @signaldoctor/tracking-plan build
cd apps/worker
SETUP_DATABASE_URL=postgres://<owner>@<host>/<db> DATABASE_URL=postgres://signaldoctor_app:<pw>@<host>/<db> \
WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true GATE_SEED=20261227 \
  node_modules/.bin/tsx ../../scripts/gate-synthetic.mts
```

A second run with seed 424242 also passed (50/50 detected, 0 false alarms, no leakage).

A first run on 27/12 was rejected by the harness itself: delayed events arrived 13–19 s after their order, under the 20 s minimum, because the wait was counted from the start of the run. Fixed in the next commit; detection and leakage results of that run were the same.

Independent reproduction: a second reviewer reran this gate on 27/12 from a clean clone at 77d6510 (seed 20261227, Postgres 16 in a throwaway container initialised by db/init/009_app_role.sh, since renamed 099_app_role.sh) with the same result: 50/50, 0 false alarms, all isolation checks passed.
