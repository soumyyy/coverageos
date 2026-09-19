# Rail slice: shared interfaces (S06 + S07 + S10)

This sheet fixes the seams between the three rail-slice plans so they can be written and built in parallel. Where it disagrees with an older section spec, **this sheet wins** (it folds in the 2026-09-20 live spike findings). The section specs remain the source for everything not mentioned here.

**Read first:** master spec §3, §8, §10; `docs/specs/sections/S06`, `S07`, `S10`; `services/payments/spike/README.md`.

## 1. What the rail slice must do (milestone M1, Sep 25)

`python -m app.gate demo --scenario match|room_rent_modified|port_underwriting_loading` takes the household A **fixture** recommendation (`fixtures/api/`, built by `app.contracts.builders`) through approval → consent → payment prep → final-terms recheck → pay or pause:

| Scenario | Ends in | Proof |
|---|---|---|
| `match` | `paid` (receipt succeeded) then `memory_updated` is out of scope for the slice | payments received exactly one execute call |
| `room_rent_modified` | `paused_terms_changed`, diff printed | payments received **zero** execute calls |
| `port_underwriting_loading` | `paused_terms_changed` (premium above the approval) | zero execute calls, and re-approval needs a new consent |

It runs against `PINE_MODE=mock` by default, and against `PINE_MODE=fallback_checkout` with real Pine UAT and real Grantex when the keys are present. No UI, no ingestion, no LLM.

## 2. Payment modes (`PINE_MODE`)

| Mode | Consent | Pay path | Status |
|---|---|---|---|
| `mock` | in-process fake, auto-grant after 1 s | local P3P 402 cycle against the insurer-sim merchant route (reuse `services/payments/spike/local-402-proof.mjs` and `merchant.mjs` logic) | offline, deterministic |
| `fallback_checkout` | real Grantex (sandbox account) | **gate-then-checkout**: after the gate says MATCHED, payments creates a Pine Orders API order (`pre_auth:false`, CARD) and returns its hosted-checkout URL; the customer pays; payments polls the order to `PROCESSED` | **proven live 2026-09-20** |
| `sandbox` | real Grantex | real P3P OTM mandate + 402 flow | blocked by a Pine-side 500 on OTM approval; implement behind the same interface, mark `@sandbox`, do not block the slice on it |

`Receipt.mode` values are exactly `mock`, `fallback_checkout`, `sandbox` (already in the contract).

## 3. Contract deltas (PR #1, contracts/receipt-checkout-url)

`Receipt` gains `checkout_url: str | None` and `failure_code: str | None`. Everything below assumes it is merged. Until it is, plans reference it as "Receipt v2".

## 4. HTTP seams (exact)

### 4.1 core gate → insurer-sim (:8200), JSON

- `POST /v1/proposals` and `POST /v1/renewal-quotes` as in S10 §2 → `{proposal_id}` / `FinalTerms`.
- `GET /v1/proposals/:id/final-terms` → `FinalTerms` (S00 contract). `pay_url` is `http://localhost:8200/v1/quotes/<quote_ref>/pay`.
- **New:** `POST /v1/quotes/:quote_ref/issue` body `{terms_hash, payment_ref}` → 200 `{issuance:{simulated_policy_ref, period_start, period_end, product_id, uin, sum_insured_paise, premium_paise}}`, or 409 `TERMS_HASH_MISMATCH`, or 409 `ALREADY_ISSUED` (idempotent replay with the same `payment_ref` returns the same 200). Used by payments in `fallback_checkout` mode after Pine reports `PROCESSED`. In P3P modes the merchant pay route performs the same issuance.
- **New:** `GET /v1/quotes/:quote_ref/issuance` → the stored issuance or 404. Core reads this after `paid`.

### 4.2 core gate → payments (:8100), JSON

Errors everywhere: `{"error":{"code","message","details"}}`.

| Call | Body | Response |
|---|---|---|
| `POST /consents` | `{approval_id, max_txn_paise, terms_hash, expires_at, return_url}` | `{consent_id, consent_url, status:"pending", terms_binding:"local"}` |
| `GET /consents/:id` | — | `{consent_id, status:"pending\|granted\|denied\|expired", terms_binding}` |
| `POST /mandates` | `{approval_id, consent_id, amount_paise}` | mock and sandbox: as S07 §2. **`fallback_checkout`: no-op**, returns `{mandate_id:"checkout", rail:"CHECKOUT", status:"active"}`. Amount above ₹1 lakh (10,000,000 paise) → 422 `AMOUNT_EXCEEDS_RAIL_CAP` in all modes. |
| `POST /payments/execute` | `{approval_id, gate_token, quote_ref, pay_url, amount_paise, terms_hash, idempotency_key}` | mock/sandbox: 200 `Receipt` (succeeded or failed). **`fallback_checkout`: 202 `Receipt` with `status:"pending"`, `checkout_url`, `pine_order_id`.** Invalid, tampered or expired token, or amount/hash differing from the token: 403 `GATE_TOKEN_INVALID` and **no outbound call of any kind**. Same `idempotency_key` → same Receipt, no second order. |
| `GET /payments/:payment_id` | — | `Receipt`. In `fallback_checkout` it refreshes from the Pine order: `PROCESSED` → `succeeded` (then payments calls insurer-sim `/issue` once), `ATTEMPTED`/`CREATED` → `pending`, `FAILED`/`CANCELLED` → `failed` with `failure_code` from Pine's `error_detail.code`. |

Core polls `GET /payments/:id` every 2 s for at most 180 s in `fallback_checkout` (the customer is completing a card checkout), and 30 s in the other modes.

### 4.3 Gate token (S06 §2, fixed here)

`token = base64url(canonical_json(payload)) + "." + base64url(HMAC_SHA256(GATE_HMAC_SECRET, base64url(canonical_json(payload))))`,
`payload = {approval_id, terms_hash, quote_ref, amount_paise, exp}` where `exp` is Unix seconds (ttl 120 s). `canonical_json` is the S00 rule set. S06 emits `fixtures/gate_token_vectors.json` (at least 6 cases: valid, tampered amount, tampered hash, expired, wrong secret, malformed); payments verifies the same vectors in vitest.

### 4.4 ComparableTerms parity

S06 emits `fixtures/comparable_terms_vectors.json` (inputs: product terms + quote + continuity; outputs: the `ComparableTerms` and its `terms_hash`). S10's TS builder must reproduce the product-derived fields and the hash byte for byte for `scenario=match`.

## 5. Ordering inside the slice (dependencies)

1. **Day 1:** S06.1 (ComparableTerms builder + vectors) and S06.3 (gate token + vectors) land first. They unblock S10.2 and S07.4.
2. In parallel from day 1: S10.1, S07.2 (skeleton, mock Pine, mock Grantex).
3. S07.3–S07.5 and S10.3–S10.4 follow their vectors.
4. S06.2, S06.4, S06.5, S06.6 (diff, approval, state machine, CLI) can use fake HTTP clients until 2 and 3 exist; the final task of S06 is the CLI run against the real services.
5. The `fallback_checkout` live smoke (S07) and the `--live` demo run happen last and need `.env` keys.

## 6. Fixtures shared by all three

- `fixtures/api/recommendation_a.json` (from `builders.recommendation_a()`): the demo recommendation. The chosen candidate is Super Star at 10L (`cand_FIXTURE_MIG`).
- `fixtures/corpus_min/` products and quotes back the insurer-sim in the slice, until S02 has verified terms.
- Test-only card: Pine UAT Visa from https://www.pinelabs.com/docs/online-payments/test-card-details. Card numbers appear **only** in the manual live-smoke README steps, never in code, fixtures or committed output.

## 7. Rules for every task in these plans

- TDD, one commit per task, plain commit messages (no co-author lines, no AI mentions), no direct commits to `master`.
- `make test` and `make contracts-check` pass before a task is reported done.
- No secrets, tokens, phone numbers, card numbers or captured Pine responses in the repo. Evidence output goes under gitignored `evidence/`.
- Owned paths only: S06 `services/core/app/gate/**` (+ `services/core/tests/gate/**`), S07 `services/payments/**`, S10 `services/insurer-sim/**` and `docs/demo/scenarios.md`. Fixture files above are written by the section named as their producer.
