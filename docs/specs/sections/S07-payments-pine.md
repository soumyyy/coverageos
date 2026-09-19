# S07: Payments service (Pine Labs P3P)

- **Wave:** spike in **Wave 0** (now, in parallel with S00); build in Wave 1 as part of the **rail slice** with S06 and S10 (revised in R1). Pine is the main Round 2 rail.
- **Without keys:** everything except S07.7 is built and tested in `mock` mode. Reading the live docs, the SDK APIs and the UAT endpoints is part of the spike and does not need keys.
- **Depends on:** S00 (TS contracts and hash).
- **Owns:** `services/payments/**`
- **Human prerequisite:**
  - Pine Labs Online dashboard, Test mode: client_id, client_secret, merchant_id.
  - Grantex access.
  - Office-hours answers to open questions Q2 and Q3.

Facts are from `docs/research/2026-09-17-external-facts.md` §2. **Re-check them against the live docs at implementation time.** SDK names and endpoints change.

## 1. Purpose

Act as **the policyholder's payment agent**:
1. Obtain scoped consent (Grantex).
2. Set up a bounded UPI One-Time Mandate.
3. When core's gate issues a valid gate token, pay the insurer (merchant) through the **P3P 402 flow**.
4. Return a verifiable receipt.

This service never decides *whether* to pay. That is S06's job.

## 2. HTTP API (Fastify, :8100, JSON; errors per the master spec §10)

| Method and path | Request | Response | Notes |
|---|---|---|---|
| `POST /consents` | `{approval_id, max_txn_paise, terms_hash, expires_at, return_url}` | `{consent_id, consent_url, status:"pending"}` | Grantex grant with scopes `mpp:payment:initiate`, `mpp:payment:max_txn_paise:<n>`. Put `terms_hash` in grant metadata **if supported** (Q2); otherwise store it locally and report `terms_binding:"local"`. |
| `GET /consents/:id` | — | `{consent_id, status: pending/granted/denied/expired, terms_binding}` | Poll or callback. The grant token is stored server-side only. |
| `POST /mandates` | `{approval_id, consent_id, amount_paise}` | `{mandate_id, rail:"UPI_OTM", status:"pending", deep_link, qr_png_base64}` | OTM ≤ ₹1 lakh default cap. Amount over the cap → 422 `AMOUNT_EXCEEDS_RAIL_CAP`. |
| `GET /mandates/:id` | — | `{mandate_id, status: pending/active/failed/expired, amount_paise}` | |
| `POST /payments/execute` | `{approval_id, gate_token, pay_url, amount_paise, terms_hash, idempotency_key}` | `Receipt` (S00) | 1. Verify the gate token (HMAC, exp; amount and terms_hash must equal the body) → 403 `GATE_TOKEN_INVALID`. 2. P3P client: request `pay_url` → 402 challenge → obtain a payment credential against the active mandate → retry with the `P3P-Credential` header and `X-CoverageOS-Terms-Hash` → 200 with `Payment-Receipt`. 3. 202/pending → poll debit status by idempotency key (max 30s). |
| `GET /payments/:id` | — | `Receipt` | |
| `POST /webhooks/pine` | Pine payload | 200 | Verify the signature if the docs provide one. Update the payment status. |
| `GET /health` | — | `{ok, mode, pine_reachable}` | |

**Persistence:** SQLite `data/payments.db` (better-sqlite3), with tables `consents`, `mandates`, `payments`. **No PII.** Store approval ids and tokens only.

## 3. Modes (`PINE_MODE`)

- **`sandbox`:** real Pine UAT (`https://pluraluat.v2.pinepg.in`) and real Grantex. Receipt `mode:"sandbox"`.
- **`mock`:** a deterministic in-process fake with the same interfaces, for tests and offline dev. Consent is auto-granted after 1s, the mandate goes active after 2s, and the receipt is signed with a local key. Receipt `mode:"mock"`, and **the UI must show a "Simulated payment" chip.**
- **`fallback_checkout`:** see §5.

## 3.1 Spike findings (2026-09-19, `services/payments/spike/README.md`)

Confirmed live against UAT with the test-mode keys:
- The client_credentials token works (`POST /api/auth/v1/token`).
- An OTM mandate can be created and returns PENDING. Its approval link is a hosted checkout page, not a UPI intent.
- The P3P 402 challenge is generated, but Pine's token step returns 409 `AUTHORIZATION_NOT_ACTIVE` until the mandate is approved. **How to approve a mandate in UAT is unproven. This is the main risk.**
- Card pre-auth is disabled on this merchant (`PRE_AUTH_DISABLED`). The fallback in §5 needs Pine to enable it.

From SDK source and docs:
- There is no metadata on Grantex grants or tokens. **Terms binding is a CoverageOS convention:** bind through the signed challenge's `resource` field plus our `X-CoverageOS-Terms-Hash` header (this answers open question Q2).
- Receipts are unsigned base64url JSON. Webhooks use HMAC-SHA256 over `id.timestamp.body`.
- An OTM allows one capture, then closes. A failed capture cannot be retried on the same mandate; a retry needs a new mandate.
- A local 402 cycle passes 17/17 checks with only Pine's HTTP endpoints stubbed (`npm run proof` in the spike folder). Reuse its code for the mock mode.
- **Grantex is live** (key and agent provisioned 2026-09-20 at `https://api.grantex.dev`). A consent request is created and returns a hosted consent URL; there is **no sandbox auto-approve**, so a person approves the consent page. A per-amount scope (`max_txn_paise:<n>`) is **rejected** (`INVALID_SCOPE`); only the registered wildcard `max_txn_paise:*` works. So `POST /consents` requests the wildcard and the cap is enforced by Grantex budget allocation plus our gate token, and the consent page cannot show the terms hash. `redirectUri` must be HTTPS, registered on the agent, with a `state` of at least 32 characters. **The full Grantex chain was proven live on 2026-09-20:** consent (needs a one-time passkey for the principal, because the account is live mode) -> grant token -> `POST /v1/budget/allocate` -> a debit above the budget is refused with 402 `INSUFFICIENT_BUDGET`. The P3P SDK's `exchangeGrantexCode` cannot send `redirectUri`, so `services/payments` must exchange the code through the raw `POST /v1/token`. Demo consequence: the consent step needs a browser and a registered passkey on the demo laptop, so keep `PINE_MODE=mock` consent as the stage fallback.
- Decision date: if OTM approval is not working by 24 Sep, switch to the §5 fallback.

## 4. Sandbox spike (do this first, time-boxed to 1 day)

Write `services/payments/spike/README.md` recording what actually worked, with request and response samples (secrets redacted):
1. Get an access token via client_credentials.
2. Create a Grantex consent. Does the hosted page work in UAT? Can metadata be attached?
3. Create an OTM mandate. How is approval simulated in sandbox (test VPA? auto-approve?)
4. Stand up the `insurer-sim` P3P merchant route (S10 §3, minimal) and complete one 402 → credential → 200 cycle.
5. Check the receipt format and signature verification.
6. Look up a webhook sample.

If step 3 or 4 is blocked by end of day, raise it in Pine office hours and continue in `mock` mode. Don't stall S06, S09 or S10.

## 5. Fallback, if OTM or P3P can't complete in sandbox by 24 Sep

- Use Pine's **standard Orders API with hosted checkout** in UAT, or **card pre-auth + capture**:
  - At approval: create an order or pre-auth for `max_payable_paise`. The user completes the sandbox checkout once.
  - At execute (gate token valid): **capture**. On pause: **cancel** the pre-auth.
- This preserves "authorise once, the agent completes later, capped".
- Receipt `mode:"fallback_checkout"`.
- The deck states honestly which path ran.

**Fallback tiers (updated 2026-09-20 after the live spike):**
1. **OTM mandate + P3P (primary).** Blocked today: OTM checkout returns a Pine-side 500, and Pine has been asked to fix it.
2. **Card pre-auth + capture/cancel.** Blocked today: `PRE_AUTH_DISABLED` on the test merchant until Pine enables it.
3. **Gate-then-checkout (PROVEN live 2026-09-20: a real UAT order reached `PROCESSED` with the Pine test card, ₹24,500).** Plain hosted checkout (`POST /orders` without pre-auth) loads and shows payment options on the test merchant. The order is created **only after the gate returns MATCHED**, so no charge is possible before the terms re-check. On CHANGED, no order exists. The user completes the Pine checkout at that moment. Receipt `mode:"fallback_checkout"`, with `terms_binding:"local"`. It loses "authorise once, the agent pays later on its own", and keeps "never charged unless the final terms match the approval". If tier 3 is used, `POST /mandates` is replaced by a no-op and `POST /payments/execute` creates the order and returns its `redirect_url` to the UI (status `awaiting_customer`), then polls `GET /orders/:id` until paid.

## 6. P3P merchant-side contract (implemented in S10, consumed here)

- `pay_url` = `http://localhost:8200/v1/quotes/:quote_ref/pay`
- The merchant must reject (409 `TERMS_HASH_MISMATCH`) when `X-CoverageOS-Terms-Hash` ≠ its own hash of the final terms for that quote. This demonstrates what native terms binding in P3P would do.
- The payment amount must equal the quote premium.

## 7. Acceptance tests (vitest)

1. **Mock mode:** consent → mandate → execute with a valid gate token → receipt succeeded. A replay with the same idempotency key → same receipt, no double charge.
2. Invalid, tampered or expired gate token → 403, and **no** outbound call to `pay_url` (nock asserts).
3. Amount in body ≠ amount in token → 403.
4. Merchant returns 409 `TERMS_HASH_MISMATCH` → receipt `failed` with code surfaced.
5. OTM amount over the cap → 422.
6. **Gate-token verification is compatible with Python:** vectors in `fixtures/gate_token_vectors.json`, generated by S06 and verified here.
7. **Sandbox smoke** (`PINE_MODE=sandbox`, tagged `@sandbox`, run manually): one full cycle against UAT. The output receipt is saved to `docs/demo/evidence/pine-sandbox-receipt.json` with secrets stripped.

## 8. Do not build

- Refunds.
- Subscriptions or recurring payments.
- UPI ReservePay.
- Payouts.
- Multiple merchants.
- Storing card or VPA details.
- Using the Pine MCP server at runtime. It may be used by developers for exploration only.
