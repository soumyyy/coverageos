# S07.1 Pine Labs sandbox spike

Date: 2026-09-19. Status: **partially live.** Pine test keys were available for the second half of this pass; the Grantex key was not.
Everything below is tagged **CONFIRMED-LIVE** (observed against `https://pluraluat.v2.pinepg.in` today), **CONFIRMED-DOCS/SDK** (read in an official doc page or in the published npm/PyPI package source), or **UNVERIFIED**.
Secrets and bearer-like URL tokens are redacted. Raw evidence (also redacted) is written to `evidence/`, which is gitignored.

Files: `local-402-proof.mjs` (offline, 17 checks), `merchant.mjs` (minimal insurer-sim P3P route, S10 section 5), `live-sandbox.mjs` (one subcommand per runbook step), `.env.example`.
This directory is its own npm package and is **not** in the pnpm workspace (`services/payments` is; `services/payments/spike` is not matched).

## 1. Summary

| Question | Answer |
|---|---|
| Token via client_credentials | CONFIRMED-LIVE. `POST /api/auth/v1/token` returns 200. |
| OTM mandate create | CONFIRMED-LIVE. `p3p.createMandate({paymentMethod: OTM})` returns a PENDING mandate plus a hosted approval URL. |
| OTM approval in UAT | **UNVERIFIED.** Approval is a hosted checkout page (`plcheckout-uat.v2.pinepg.in`). No test VPA is documented. Needs a human in a browser. |
| P3P 402 cycle against real Pine | CONFIRMED-LIVE up to `POST /mpp/v1/token`, which returned 409 `AUTHORIZATION_NOT_ACTIVE` because the mandate was still PENDING. Debit and receipt from real Pine are UNVERIFIED. |
| P3P 402 cycle offline | CONFIRMED. `npm run proof` passes 17/17 with real SDK code and a stubbed Pine (section 4). |
| Terms binding in grants/credentials | **Not native.** A derived binding via the signed challenge `resource` works (section 3.3). |
| Receipt signature | **There is none.** The `Payment-Receipt` is plain base64url JSON. |
| Webhook signature | CONFIRMED-DOCS, and reproduced against Pine's published vector. |
| Grantex | BLOCKED (no API key). Hosted-sandbox auto-approve and metadata are UNVERIFIED. |
| Card pre-auth / Orders pre_auth | **Disabled for this merchant** (live 422 and 500). Needs Pine to enable. |
| Plain hosted checkout (no pre-auth) | CONFIRMED-LIVE. Order create returns 200 with a `redirect_url`. |

## 2. Findings

### 2.1 Auth (CONFIRMED-LIVE, and docs)

Docs: https://www.pinelabs.com/docs/online-payments/api/authentication/generate-token

```
POST https://pluraluat.v2.pinepg.in/api/auth/v1/token
Content-Type: application/json
Request-ID: <uuid, 1-50 chars>          (docs list it; the SDKs omit it and it still works)
Request-Timestamp: <ISO-8601 UTC>
{"client_id":"<id>","client_secret":"<secret>","grant_type":"client_credentials"}
```

Live response (HTTP 200, 547 ms): `{"access_token":"<redacted>","refresh_token":"<redacted>","expires_at":"2026-09-19T09:11:31Z"}`.
About 2 hours of validity. **The response also carries a `refresh_token` that the docs do not list.** Treat it as a secret.
A bad credential returns 401 `{"status":401,"message":"You are not authenticated to perform the requested action.","traceId":...}` (live, with placeholder creds).
The SDKs cache and refresh the token themselves (`AuthManager`, refresh 60 s before expiry). Subscription and payment calls also want `Merchant-ID: <merchant id>`.

### 2.2 P3P SDKs (CONFIRMED-SDK: package source read from the npm tarballs)

- `p3p-client-sdk@1.3.0`, `p3p-server-sdk@1.3.0` (npm, modified 2026-09-08). Both depend on `@grantex/sdk@0.3.8` (npm latest is 0.6.0). CJS, Node >=18, MIT. Repos: `plural-pinelabs/mpp-client-sdk-typescript`, `plural-pinelabs/mpp-server-sdk-typescript`.
- **Python client SDK exists**: PyPI `pinelabs-online-p3p-client-sdk` 1.3.0 (the facts file said none was found). Server: `pinelabs-online-p3p-server-sdk` 1.3.0.
- Docs: https://www.pinelabs.com/docs/online-payments/ai/p3p , `/quickstart` , `/sdks`.
- Docs inconsistency: the overview page says "live on UPI ReservePay and Cards"; the quickstart says OTM, ReservePay and Cards are all "Available now". The SDK enum has `RESERVE_PAY | OTM | CARD | CREDIT_EMI`. Live UAT accepted `OTM`.

**Server** (`PineLabsOnlineP3P.create(config)`):
- Required config: `clientId`, `clientSecret`, `env` (`P3PEnvironment.SANDBOX` = `https://pluraluat.v2.pinepg.in`), `paymentGateway` (`PaymentGateway.PineLabsOnline` = `"PINE LABS ONLINE"`), `availablePaymentMethods[]`. Optional: `merchantId` (sent as `Merchant-ID`), `realm` (defaults to `env`), `grantex{...}`, `fetch`, `maxRetries`, `defaultChallengeExpirySeconds` (300).
- `decidePayment({credentialHeader, grantexTokenHeader, config, chargeOptions})` returns `{action: challenge|proceed|pending|failed|error|grant_required|grant_invalid, status, headers, problemDetails, captureResult, receiptHeader}`.
- **Challenge**: `WWW-Authenticate: Payment <base64url JSON>`, where the JSON is `{id, realm, intent:"charge", request:{scheme:"exact", amount:"<major units, 2dp>", currency, resource, availablePaymentMethods[]}, expires}`.
  - **`id = "ch_" + hex(HMAC-SHA256(key="p3p-challenge-v1:"+clientSecret, msg = realm|intent|base64url(JSON(request))|expires))`** (`dist/utils/hmac.js`).
  - The challenge is verified **locally by the merchant SDK**, using the client secret. No Pine call is needed, and only the merchant can verify it.
- **Credential** (`P3P-Credential: Payment <base64url>`) is `{challenge, source: <mobile>, payload:{type:"token", token, payment_method, payment_method_reference_id?, mobile_number?}}`. `CredentialVerifier` checks realm, expiry, the HMAC, that a token is present, and that `payment_method` is in both the challenge and server config.
- **Capture**: `POST {base}/mpp/v1/debit` with headers `Authorization: Bearer`, `Idempotency-Key`, `Merchant-ID`, and body `{payment_method, customer:{mobile_number}, merchant_order_reference, payment_amount:{value,currency}, payment_token, challenge_id, payment_method_reference_id}`.
  - The `Idempotency-Key` is `chargeOptions.merchantOrderReference`, else a random UUID.
  - HTTP 202 means the SDK polls `GET /mpp/v1/debit/{idempotencyKey}` up to `maxRetries` and never re-POSTs. If still pending, `decidePayment` returns `action:"pending"`, status 202.
  - Pending statuses: `PENDING, CREATED, OMS_PAYMENT_SUBMITTED, PROCESSING`. Terminal statuses seen in docs: `SUCCESS`, `FAILED`.
- **Other server methods**: `createMandate` / `createPreAuthorization` (`POST /mpp/v1/pre-authorize`), `getMandate` (`GET /mpp/v1/authorization/{id}`), `getMandateBalance` (`GET /mpp/v1/balance`, **ReservePay only**), `revokeMandate` (`POST /mpp/v1/revoke`), `getDebitStatus`, `getOrder`, `createRefund`, and Grantex helpers (`createGrantexAuthorization`, `exchangeGrantexCode`, `allocate/debit/getGrantexBudget...`).

**Client** (`PineLabsOnlineClient.create({clientId, clientSecret, env, ...})`):
- `client.get/post/...(url, init, ctx)` with `ctx = {mobileNumber, paymentMethod (required), paymentMethodReferenceId?, grantexToken?}`.
- Flow: request; if 402 with `WWW-Authenticate: Payment`, `decodeChallenge` + `validateChallenge` (amount, expiry, method allowed), then `POST {base}/mpp/v1/token` with `{payment_method, customer:{mobile_number}, challenge_id, payment_amount:{value(paise),currency}, payment_method_reference_id?}`, then retry with `P3P-Credential` (+ `X-Grantex-Token`). `onChallenge(ch)` runs before token creation, so throwing there aborts before any Pine call. `onPaymentComplete(receipt)` runs after a 200 with a receipt.
- Standalone helpers exported: `decodeChallenge`, `validateChallenge`, `decodeReceipt`.
- **Docs bug**: the quickstart shows `selectedPaymentMethod` in `PineLabsOnlineClient.create(...)`. The 1.3.0 types have no such field; the method goes in the per-request context (`paymentMethod`), as the `/sdks` page and the README show.

### 2.3 Grantex (CONFIRMED-SDK/DOCS; live BLOCKED, no API key)

- Consent creation is done **through the server SDK**: `p3p.createGrantexAuthorization({userId, agentId (raw "ag_..."), scopes[], redirectUri?, expiresIn?, codeChallenge?...})`. It calls `@grantex/sdk` `authorize()` = `POST /v1/authorize`, and returns `{authRequestId, consentUrl}`. The hosted consent page is `<baseUrl>/consent?req=<authRequestId>`.
- Callback: `GET redirectUri?code=...`. Add your own `state`, because some callbacks omit `authRequestId` (Pine `/sdks` page). Exchange with `p3p.exchangeGrantexCode({code, agentId})` (`POST /v1/token`), which returns `{grantToken, grantId, scopes, expiresAt}`.
- Budget is **not automatic**: `allocateGrantexBudget({grantId, initialBudget (paise), currency:"INR"})`, `POST /v1/budget/allocate`. Pine docs say allocate in paise, do not divide by 100.
- Scopes: `mpp:payment:initiate`, `mpp:payment:max_txn_paise:<n>`. The agent is registered with `mpp:payment:max_txn_paise:*`; the consent request asks for a concrete value. The server SDK enforces the cap in `decidePayment` (`transaction-limit-exceeded`, 403). Verified offline in the proof.
- Grant token: RS256 JWT, verified via JWKS. Claims: `iss, sub, agt, dev, scp[], iat, exp, jti, grnt?`. **No metadata or custom claims.**
- **Metadata / `terms_hash` on a grant: NOT SUPPORTED.**
  - `AuthorizeParams` in `@grantex/sdk` 0.3.8 and 0.6.0 has no metadata field (fields: agentId, userId, scopes, audience(0.6), expiresIn, redirectUri, state(0.6), codeChallenge, codeChallengeMethod).
  - The P3P server SDK's `GrantexAuthorizationOptions` has none either.
  - `metadata` exists only on audit-log entries, not on grants.
  - **Whether hosted Grantex accepts an arbitrary scope string (`coverageos:terms_hash:<hex>`) is UNVERIFIED** (runbook step 2 probes it with `SPIKE_TRY_TERMS_SCOPE=1`).
- Grantex sandbox auto-approve: https://grantex.dev states "sandbox auto-approves" and `authorize()` can return `code` immediately (`AuthorizationRequest.code`, `.sandbox` in the SDK types). If that holds for Pine's hosted instance, **the hosted consent page will not be exercised**. UNVERIFIED for Pine's instance.
- **Base URL ambiguity (must resolve before the live Grantex run):**
  - SDK constant `GRANTEX_SANDBOX_BASE_URL = https://grantex.test.pinelabs.com`. This host **does not resolve in DNS** (checked from this machine today).
  - Prod `https://grantex.pinelabs.com/.well-known/jwks.json` returns 200.
  - The Pine quickstart's own examples use `https://api.grantex.dev` for `hosted.baseUrl` and `https://grantex.dev` as issuer. `https://api.grantex.dev/.well-known/jwks.json` also returns 200.
  - Use the base URL that matches where the API key was issued (`grantex.dev` signup per Pine docs).
- Grantex webhook helper: `verifyWebhookSignature(payload, header, secret)` = `"sha256=" + HMAC-SHA256(secret, payload)` in `X-Grantex-Signature` (`@grantex/sdk` source). Not needed for the payment path.

### 2.4 OTM mandate (create/status CONFIRMED-LIVE; approval UNVERIFIED)

Docs: https://www.pinelabs.com/docs/online-payments/one-time-mandate (+ `/faqs`, `/integration-steps`).

Product limits (CONFIRMED-DOCS): block funds once, **capture once** (the mandate closes after capture), partial capture allowed, unused block released. Validity up to **60 days**. Default cap **₹1 lakh** "for general merchant categories"; "certain specified segments may support different limits". The customer **cannot** revoke an active OTM from a UPI app; the merchant releases it. The FAQ lists **"insurance underwriting"** as a use case. "Confirm your approved limits with the Pine Labs Online team."

Two API surfaces exist for OTM, and they differ:
- **P3P path (what we would use, CONFIRMED-LIVE):**
  ```
  p3p.createMandate({paymentMethod: OTM, mobileNumber, amount: Amount(paise,"INR"), validityInDays, callbackUrl?,
                     merchantMetadata?, idempotencyKey})
  -> POST /mpp/v1/pre-authorize   { payment_method:"OTM", customer:{mobile_number}, amount:{value,currency},
                                    validity_in_days, description, merchant_metadata{...} }   Idempotency-Key header
  ```
  Live response (redacted): `{payment_method:"OTM", payment_method_reference_id:"v1-sub-2609190711...", customer:{customer_id, merchant_customer_reference, mobile_number:"******9999", global_customer_id}, challenge_url:"https://pluraluat.v2.pinepg.in/api/v3/checkout-bff/redirect/checkout?token=<redacted>&subscription_id=v1-sub-...", status:"PENDING", amount:{value:10000,currency:"INR"}, order_id:"v1-2609190711...", validity_in_days:7, expiry_at:"2026-09-26T07:11:38Z"}`.
  - `payment_method_reference_id` is a **subscription id** (`v1-sub-...`). The mandate is a Pine "OT subscription" underneath. The SDK returns `challenge.qr_url == challenge.deep_link == challenge_url`, so the SDK-reported `deep_link` is **not a UPI intent URI**, it is an HTTPS hosted-checkout page. The docs say to render `deep_link` as a QR, which would encode this HTTPS URL.
  - Status: `GET /mpp/v1/authorization/{id}` returned `PENDING` (live). The raw record has only `payment_method, payment_method_reference_id, merchant_id, customer, status, amount, description, validity_in_days, expiry_at, challenge_url, external_reference_id`.
  - **The `merchant_metadata` we sent (`terms_hash`, `quote_ref`) is NOT echoed** on the status read. Persistence is UNVERIFIED.
  - Docs say `ACTIVE`, `APPROVED` or `SUCCESS` count as usable.
  - Reusing an idempotency key produced **HTTP 500** `"Subscription already exists for the given client unique reference."` instead of replaying the first response. Do not rely on Pine idempotent replay for mandate creation; persist the id.
- **Raw OT subscription path (docs only, UNVERIFIED live):** `POST <subscription-base-url>/api/v1/public/subscriptions/ot` (`plan_details.amount` in paise, `validity_days`, `merchant_metadata`), mandate registration `POST /api/pay/v1/orders/{order_id}/payments` with `mandate_info.request_type: "CREATE_MANDATE"`, presentation (debit) `POST /api/v1/public/presentations`, fetch `GET /api/v1/subscriptions/ot/{id}`. Statuses `CREATED -> ACTIVE`, presentation `PENDING -> SUCCESS|FAILED`. The docs say **"In simulator-based non-production testing, no separate bank app or challenge_url handling may be required if the simulator marks mandate authorization as successful"**. That is the only documented hint about sandbox approval, and it is conditional. `<subscription-base-url>` is not defined on the page. The OTM page also says "Ask your account manager to enable UPI OTM for your merchant account". It **worked without an explicit enablement step on this UAT merchant**.

**How approval works in UAT: UNVERIFIED.**
- The approval link opened to `https://plcheckout-uat.v2.pinepg.in/?token=...&subscription_id=...` (a JS app, HTTP 200).
- Programmatic browser automation timed out here, so the page was never driven.
- No test VPA is documented anywhere we found. The UPI test data page only has an **amount-band simulator**: ₹100-50,000 success, ₹50,100-60,000 pending, ₹60,100-70,000 failed, ₹70,100-80,000 HTTP 404, ₹80,000+ timeout, and says "UPI transactions in UAT process against real rails". https://www.pinelabs.com/docs/online-payments/test-card-details
- **Design consequence:** keep test amounts ≤ ₹50,000 (5,000,000 paise). A real premium above ₹50k lands in the pending/failed bands in UAT.

### 2.5 The 402 cycle

**Against real Pine (CONFIRMED-LIVE, partial).** `node live-sandbox.mjs pay` with the PENDING OTM mandate:
1. Local merchant returned 402 with a challenge (amount `"100.00"`, resource carrying `terms_hash`).
2. The client SDK called Pine `POST /mpp/v1/token`, which returned **HTTP 409** `{"code":"AUTHORIZATION_NOT_ACTIVE","message":"Authorization v1-sub-... is not active"}`.
3. No credential was minted, so the debit and receipt paths are UNVERIFIED against real Pine.
Conclusion: the client credentials, merchant SDK, and challenge shape are accepted by Pine, and Pine refuses a token for an inactive mandate. Once the mandate is approved, the remaining steps are the same code path as the offline proof.

**Offline (CONFIRMED, `npm run proof`, 17/17).** Real, unmodified SDK code in both roles plus a real HTTP merchant route on 127.0.0.1. **Only Pine's three HTTP endpoints are stubbed** through the SDKs' documented `fetch` injection point, and the Grantex verifier uses the documented `verifier` test hook.
- The stub's response shapes for `/mpp/v1/token` and `/mpp/v1/debit` are inferred from the SDK parsers and are **UNVERIFIED** against Pine. `/api/auth/v1/token` is shaped from the docs.
- The proof shows: 402 + `WWW-Authenticate: Payment`; sequence auth -> token -> auth -> debit; token and debit carry the same `challenge_id`; `Idempotency-Key = quote_ref`; receipt fields; tamper detection; Grantex cap; the terms-hash checks in section 3.3; and Pine's webhook signature example vector.
- **There is no test/mock mode built into the SDKs.** The only reason a credential-free run is possible is the injectable `fetch`.

### 2.6 Receipt (CONFIRMED-SDK and offline; live UNVERIFIED)

`Payment-Receipt: Payment <base64url JSON>` with fields `{status:"success"|"failure", timestamp, reference (= capture_id or merchant_payment_debit_reference), challengeId, orderId, merchantOrderReference, settlement:{amount:"<major units 2dp>", currency}, paymentGateway, paymentMethod}`.
**It carries no signature.** The server SDK just base64url-encodes its own JSON (`buildReceiptHeader`), and the client `decodeReceipt` only parses it. The overview page claims "cryptographically verifiable receipts", but the SDK 1.3.0 source has no signing or verification code. **Do not treat `Payment-Receipt` as evidence of payment on its own**; confirm with `getDebitStatus` (or the Orders `GET`) using Pine credentials, and keep `capture_id`, `order_id` and the raw debit payload. Raised as office-hours question Q5.

### 2.7 Webhooks (CONFIRMED-DOCS; live UNVERIFIED)

Docs: https://www.pinelabs.com/docs/online-payments/developer-tools/webhooks/signature-verification and `/available-events`.
- Headers: `webhook-id`, `webhook-timestamp` (unix seconds), `webhook-signature` (`v1,<base64>`, possibly space-separated multiple).
- Signature = `base64( HMAC-SHA256( key = base64_decode(secret_key), msg = webhook-id + "." + webhook-timestamp + "." + rawBody ) )`. The secret comes from Dashboard, Settings. Verification is described as mandatory. Compare in constant time and bound the timestamp. **Reproduced in the proof against Pine's published vector** (`msg_2nEfCaUDn9fynC9Kz2upo1QSydl` / `1728543028` / secret `abc1234`).
- Payload envelope: `{"event_type":"...","data":{...}}`. Subscription events also carry `event_id`, `merchant_id`. Relevant events: `ORDER_AUTHORIZED, ORDER_PROCESSED, ORDER_CANCELLED, ORDER_FAILED, PAYMENT_FAILED, SUBSCRIPTION_ACTIVATED, SUBSCRIPTION_CHARGED, SUBSCRIPTION_COMPLETED, SUBSCRIPTION_PENDING, SUBSCRIPTION_CANCELLED, SUBSCRIPTION_HALTED, ...`.
- **No P3P/MPP-specific event is documented.** The OTM/P3P mandate is an OT subscription, so `SUBSCRIPTION_ACTIVATED` (mandate approved) and `SUBSCRIPTION_CHARGED` (debit executed) are the likely ones. UNVERIFIED whether P3P debits emit `ORDER_PROCESSED` or `SUBSCRIPTION_CHARGED`. The `callbackUrl` on `createMandate` is documented as a **post-authorization redirect**, not a webhook.
- Where the webhook URL is registered is not documented on the pages read. Ask Pine (Q6).

### 2.8 Fallbacks

**Fallback A, Orders API hosted checkout, card pre-auth + capture/cancel** (docs: https://www.pinelabs.com/docs/online-payments/hosted-checkout/integration-steps , `/payment-lifecycle/orders`):
- `POST /api/checkout/v1/orders` with `{merchant_order_reference, order_amount:{value,currency}, integration_mode:"REDIRECT", pre_auth:true, allowed_payment_methods:[...], callback_url, purchase_details, merchant_metadata}` returns `{token, order_id, redirect_url}`.
- Capture: `PUT /api/pay/v1/orders/{order_id}/capture` with `{merchant_capture_reference, capture_amount}`. Cancel: `PUT /api/pay/v1/orders/{order_id}/cancel`. Read: `GET /api/pay/v1/orders/{order_id}` (or `/orders/reference/{merchant_order_reference}`). Capture/cancel only when the order is `AUTHORIZED`. Webhooks `ORDER_AUTHORIZED`, then `ORDER_PROCESSED` or `ORDER_CANCELLED`. Pre-auth is documented as **Cards and PayByPoints only, not UPI**.
- **Live today:** `pre_auth:true` -> **HTTP 422 `OPERATION_NOT_ALLOWED` / `PRE_AUTH_DISABLED`** ("PreAuth disabled for Merchant"). `pre_auth:false`, `allowed_payment_methods:["CARD","UPI"]` -> **HTTP 200**, `redirect_url` returned (plain single-shot payment, no hold). P3P card pre-authorization (`method: CARD`) -> HTTP 500 "unexpected error" (probably the same disabled capability; UNVERIFIED).
- So the documented hold-then-capture fallback is **blocked by merchant configuration**, and needs Pine to enable pre-auth.
- Plain checkout (`pre_auth:false`) charges immediately on the customer's approval. It cannot do "authorize once, agent completes later" and would **pay before the terms re-check**. It is only a last-resort demo with a different story (see section 6).

**Fallback B, Pine MCP** (`pinelabs-mcp@1.0.6`, UAT endpoint `https://pluralai.v2.pinepg.in/mcp`): the spec says exploration only, never at runtime. Not evaluated further.

## 3. Terms binding, what is available today

### 3.1 Grants: no metadata (section 2.3). Custom-scope carrying the hash is UNVERIFIED on hosted Grantex.
### 3.2 Credentials/tokens: `POST /mpp/v1/token` accepts `{payment_method, customer, challenge_id, payment_amount, payment_method_reference_id}`. No free-form field. Pine binds the token to the `challenge_id` and amount.
### 3.3 Derived binding through the challenge (works today, proven offline)
`challenge.id` is an HMAC over `request`, which includes the merchant-chosen `resource`. `challenge_id` is sent to Pine on both `/mpp/v1/token` and `/mpp/v1/debit`. If the insurer-sim merchant puts the terms hash in `resource` (`/v1/quotes/<ref>/pay?terms_hash=<hash>`):
1. The challenge is signed with a key only the merchant holds, so the terms commitment is tamper-evident to the merchant.
2. The CoverageOS agent can refuse to mint a Pine token unless `challenge.request.resource` commits to the hash the user approved (`onChallenge` throws before any Pine call; proven).
3. The merchant refuses to issue a challenge at all if `X-CoverageOS-Terms-Hash` does not match its own quote (409 `TERMS_HASH_MISMATCH`; proven), which is what S10 section 5 already specifies.
Limits: this is a **merchant-honesty** binding, not a Pine-enforced one. Pine sees only an opaque `challenge_id`; a real insurer would have to adopt the convention. The CoverageOS gate token remains the authoritative "user approved these terms" proof. Pine never learns the hash. That is the honest deck line: "P3P binds amount, resource and expiry, not contract terms; we bind terms in the merchant challenge and the gate token."

## 4. Local proof

```
cd services/payments/spike && npm install && npm run proof    # exit 0 = 17/17
```
It prints the real challenge, the `/mpp/v1/token` and `/mpp/v1/debit` request bodies the SDKs build, the receipt, and negative cases. Nothing leaves the machine.

## 5. Runbook for the remaining live steps (under an hour)

Prerequisites: Node >=18. `cd services/payments/spike && npm install`. Put values in the repo-root `.env` (already holds `PINE_CLIENT_ID/SECRET/MERCHANT_ID`) or in `./.env` per `.env.example`. Run every step as
`node --env-file=/Users/soumya/Developer/CoverageOS/.env live-sandbox.mjs <step> [arg]`
with `SPIKE_MOBILE=<10-digit test mobile>` and `SPIKE_TERMS_HASH=sha256:<64 hex>` exported. `SPIKE_AMOUNT_PAISE` defaults to 2450000 (₹24,500; the UPI success band is ₹100-50,000, so keep it <= 5000000). State goes to `.spike-state.json`; `reset` starts a new quote. Everything under `evidence/` is redacted (secrets, mobile masked) but **re-check before copying anything into `docs/`**, and strip the `token=` query on checkout URLs.

| # | Step | Command | Expected | Record |
|---|---|---|---|---|
| 1 | Token (DONE) | `... token` | HTTP 200, `access_token`, `refresh_token`, `expires_at` | latency, keys (`evidence/01-token.json`) |
| 2 | Grantex consent (**LIVE 2026-09-20: key works, see section 5.1**) | set `GRANTEX_API_KEY`, `GRANTEX_AGENT_ID` (agent registered with scopes `mpp:payment:initiate` and `mpp:payment:max_txn_paise:*`), correct `GRANTEX_BASE_URL`; `... consent` (add `SPIKE_TRY_TERMS_SCOPE=1` for the terms-scope probe; `SPIKE_ALLOCATE_BUDGET=1` to allocate a budget) | Either a `code` returned immediately (sandbox auto-approve: hosted page NOT exercised) or a `consentUrl` to open, then the callback on `localhost:8787` | Did authorize return `code`? Did the hosted page render? Did the custom scope get rejected or accepted? JWT claims (does `scp` contain the terms scope?). Which base URL worked |
| 3a | Mandate create (DONE, OTM) | `... mandate` | PENDING + `challenge_url` | as in section 2.4 |
| 3b | **Mandate approval (MANUAL)** | open the `approve via:` URL in a browser; if it wants a VPA/PIN, try the simulator flow; note exactly what the page asks for | ACTIVE within seconds | Screenshot(s); what input succeeded; time to ACTIVE. If nothing works, go to Q2 immediately |
| 3c | Mandate status | `... mandate-status --wait` (polls up to 5 min) | `payment_status` ACTIVE / APPROVED / SUCCESS | the exact status string and raw record; whether `merchant_metadata` ever appears |
| 4 | 402 -> credential -> 200 | `... pay` (uses the local merchant on 127.0.0.1, real UAT Pine) | HTTP 200 + `Payment-Receipt`; on 202 run `... debit-status <quote_ref>` | raw `/mpp/v1/token` and `/mpp/v1/debit` outcomes (`04-pay.json` includes `capture_result`), latency, pending or immediate, receipt |
| 5 | Receipt check | inspect `04-pay.json` `receipt_decoded` and `capture_result`; run `... debit-status` | receipt fields as section 2.6; debit status `SUCCESS` | whether debit status matches the receipt; whether anything signed comes back from Pine |
| 6 | Webhook | expose `:8788` with a tunnel (`cloudflared tunnel --url http://localhost:8788`), register the URL and copy the secret in the dashboard, `export PINE_WEBHOOK_SECRET=<base64 secret>`, `... webhook-listen`, then repeat step 3 or 4 | events arrive with `webhook-*` headers, `signature_verified=true` | event names for mandate approval and debit, the payload sample, signature result |
| F | Fallback probes | `... checkout-create` (add `SPIKE_PRE_AUTH=0` for plain), `order-status`, `order-capture`, `order-cancel`, `mandate` with `SPIKE_PAYMENT_METHOD=CARD` | plain: 200 + `redirect_url` (done). Pre-auth: 422 until Pine enables it | after Pine enables pre-auth: full authorize -> capture and authorize -> cancel |
| R | Release | `... mandate-revoke` | revoke result | whether an OTM block can be released via API |

### 5.0 Pine UAT payment findings (2026-09-20)

- **OTM mandate approval fails in the hosted page** with a Pine-side HTTP 500 ("An unexpected internal server error occurred"). Mandate creation itself works and returns PENDING. Escalated to Pine.
- **Card pre-auth is disabled** on the test merchant (`OPERATION_NOT_ALLOWED: PreAuth disabled for Merchant`, HTTP 422 on Orders).
- **Plain hosted checkout works.** `SPIKE_PRE_AUTH=0 ... checkout-create` returns a `redirect_url`; the page offers **CARD only** (no UPI). Paying with Pine's UAT test Visa (see https://www.pinelabs.com/docs/online-payments/test-card-details) and the 3-D Secure test page ended with the order at `PROCESSED`. The 3-D Secure OTP is not published by Pine; `123456` worked.
- A real card entered by mistake was declined by the acquirer (`PAYMENT_DECLINED / record_not_found`, order stayed `ATTEMPTED`) and the same order accepted the retry with the test card, so retries on one order are fine. Never use real cards in UAT.
- Consequence: the payment path that works today is the **gate-then-checkout tier** (S07 section 5).

### 5.1 Grantex live findings (2026-09-20, key and agent `ken-casecom` provisioned via grantex.dev signup)

- Base URL that works: `https://api.grantex.dev` (default in the runner). The agent was registered with scopes `mpp:payment:initiate` and `mpp:payment:max_txn_paise:*` and has no redirect URIs.
- `POST /v1/authorize` (raw API uses `principalId`; the P3P SDK wrapper takes `userId`) returns `authRequestId`, `consentUrl` (`https://grantex.dev/consent?req=...`) and `expiresAt`. **It does not return a code, so sandbox auto-approve did not happen; the hosted consent page must be approved by a person.**
- **A specific cap scope is rejected:** `mpp:payment:max_txn_paise:2450000` returns 400 `INVALID_SCOPE` ("Requested scopes exceed the Agent registration"). The registered wildcard `max_txn_paise:*` and `mpp:payment:initiate` alone are accepted. So the per-payment cap cannot ride in the scope string; enforce it with budget allocation (`allocateGrantexBudget`, `SPIKE_ALLOCATE_BUDGET=1`) and with our own gate token. By the same logic a custom `coverageos:terms_hash:<hex>` scope would be rejected unless the agent is registered with it (the exceed-registration error fired for both probes; the terms scope was not tested on its own).
- `redirectUri` must be HTTPS (`Invalid redirectUri: HTTP URLs are disabled; use HTTPS`). The runner now omits it unless `SPIKE_REDIRECT_URI` (an https tunnel URL) is set.
- **The whole Grantex chain now works end to end (2026-09-20).** consent -> grant token -> budget -> over-cap block, all live:
  1. The account is `mode: live`, so approval needs a passkey for the principal (`No FIDO credentials registered for this principal` until one exists). `PATCH /v1/me {fidoRequired:false}` does not help (already false), `POST /v1/authorize/:id/approve` is refused (`Live authorization requests must be approved through the consent flow`), an allow policy does not auto-approve, and every signup creates a `live` account. Register one passkey with `grantex-passkey-console.js` (browser console on grantex.dev; the register/verify body is `{challengeId, response}`).
  2. Without a redirect URI the consent page shows only "Approved" and discards the code. Register an HTTPS redirect URI on the agent (`PATCH /v1/agents/:id {redirectUris:[...]}`), send `redirectUri` plus a `state` of at least 32 characters, and read `code` from the address bar after approving. `grantex-consent.mjs` does all of this.
  3. `POST /v1/token {code, agentId, redirectUri}` returns `grantToken`, `grantId`, `refreshToken`, `scopes`, `expiresAt` (24h). **The P3P server SDK's `exchangeGrantexCode` cannot send `redirectUri`** and fails with `REDIRECT_URI_MISMATCH`, so the runner exchanges through the raw API. The grant JWT carries `scp` (the granted scopes), `agt`, `sub`, `grnt`, `exp`.
  4. `POST /v1/budget/allocate {grantId, initialBudget: 2450000, currency:"INR"}` returns 201 with `remainingBudget`. A debit above the budget returns **402 `INSUFFICIENT_BUDGET`** and leaves the balance unchanged. This is the "amount over cap: blocked" path, enforced by Grantex itself.

Clean-up: `mandate-revoke`, and delete `.spike-state.json`. Test mandates auto-expire after `SPIKE_VALIDITY_DAYS` (default 7). Two test mandates from this pass are already live in UAT (one OTM; the card attempt did not create one); both are for a placeholder mobile and hold no money.

## 6. Risks and recommendation

Biggest risks to the OTM/P3P path, in order:
1. **OTM approval in UAT is unproven.** Approval goes through a hosted page and, per Pine, UPI in UAT "processes against real rails". If a human cannot complete it without a real bank app, the debit and receipt cannot be demonstrated live. **Ask Q2 first; do not wait on the answer to keep building in mock.**
2. **Capture-once semantics.** An OTM has one capture and then closes. That fits "pay once after the re-check" and a partial capture can be lower than the block, but a failed or disputed capture cannot be retried against the same mandate. The runner must not loop on debit failures.
3. **The 60-day validity and ₹1 lakh cap.** Both fit, but the cap is "general merchant categories"; insurance merchants may differ (Q3).
4. **Terms binding is not native** (sections 3.1 to 3.3). It is a CoverageOS convention; be explicit in the deck.
5. **Receipt is unsigned and P3P webhooks are undocumented.** Reconcile with `getDebitStatus` and treat the receipt as a convenience.
6. **Hosted Grantex is still unknown**: sandbox host DNS, auto-approve vs hosted page, custom scopes. It may be a consent step we cannot demonstrate, in which case S07 mock/consent is a stand-in.
7. **Merchant enablement gaps**: pre-auth is disabled (fallback A blocked), the card pre-auth returns 500.
8. **Response-shape drift.** The SDKs tolerate many field-name variants (`payment_token|scoped_token|token`, `data` envelopes). Treat the live samples as the source of truth and re-run this spike if the SDK version changes.

**Fallback recommendation.** Keep OTM + P3P as the primary path and continue in `mock` mode meanwhile (spec section 3). Decide on **24 Sep** (spec section 5 deadline):
- If OTM approval works by then, no fallback is needed.
- If not, pick **Orders hosted checkout with `pre_auth:true` + capture/cancel (Fallback A)**, but only if Pine enables pre-auth on this merchant (a one-line ask, Q4), because it keeps "authorize once, agent completes later, capped, cancel on pause" and the receipt states `mode:"fallback_checkout"`.
- **Do not fall back to plain (`pre_auth:false`) checkout** for the paid path: it charges at approval time, before the re-check, which breaks the product's core promise. Use it only as a clearly labelled "simulated payment" visual.

## 7. Office-hours questions

Send to pgintegration@pinelabs.com (support address in the P3P docs) and ask at the Pine office hour.

| # | Question | What the answer changes |
|---|---|---|
| Q1 | Can a **terms hash / arbitrary metadata be bound** to (a) a Grantex grant, (b) the P3P token created at `/mpp/v1/token`, or (c) the challenge and debit (e.g. echoed on the receipt or in the `Payment-Receipt`)? Is `merchant_metadata` on `/mpp/v1/pre-authorize` persisted and returned anywhere, including webhooks? Does hosted Grantex accept a custom scope such as `coverageos:terms_hash:<hex>`? | Yes: put `terms_hash` there and report `terms_binding:"native"`/`"grant"`; drop the merchant-challenge convention as the primary story. No: keep section 3.3 and `terms_binding:"local"` (S07 section 2). |
| Q2 | **How is an OTM mandate approved in UAT?** Is there a test VPA, simulator mobile number or auto-approve rule? Does the amount-band simulator (₹100-50,000 = success) apply to mandate registration and to `/mpp/v1/debit`? Is our sandbox mobile required to be a specific number? | If a simulator path exists: full live demo. If not: the live OTM debit cannot be shown, we run mandate creation live and the debit in mock, and we may switch to Fallback A. |
| Q3 | **OTM cap and MCC for insurance merchants.** Is the insurer merchant category subject to a different NPCI OTM limit than ₹1 lakh? Do we need OTM enabled per merchant account, and is a merchant that is the *payer's agent* (not the insurer) allowed? Is the payee the insurer or CoverageOS? | Sets the `AMOUNT_EXCEEDS_RAIL_CAP` threshold and the persona premium sizes; may force pre-payment splits or a different rail. Also decides who the merchant of record is. |
| Q4 | **Enable pre-auth** on our UAT merchant (`OPERATION_NOT_ALLOWED / PRE_AUTH_DISABLED` on Orders; HTTP 500 on P3P `CARD` pre-authorization). Is card pre-auth supported on P3P (`CARD`) in UAT? | Unblocks Fallback A (authorize -> capture / cancel) and the card method; otherwise no working fallback exists. |
| Q5 | **Receipt authenticity.** The P3P overview says receipts are "cryptographically verifiable", but `p3p-server-sdk` 1.3.0 emits unsigned base64url JSON. Is there a signing scheme, a JWKS, or a receipt-verification endpoint? | Yes: verify signature and store a verifiable receipt. No: reconcile every payment with `getDebitStatus` and label the receipt as merchant-attested. |
| Q6 | **Webhooks.** Where is the webhook URL registered, which events fire for a P3P/OTM mandate approval and debit (`SUBSCRIPTION_ACTIVATED`, `SUBSCRIPTION_CHARGED`, `ORDER_PROCESSED`?), and does UAT deliver them? Is the signature scheme (`webhook-id.timestamp.body`, base64-decoded secret) the same for P3P events? Is the `callbackUrl` on `createMandate` a redirect or a webhook? | Lets `POST /webhooks/pine` drive status instead of polling; sets the polling fallback (S07 section 2, 30 s). |
| Q7 | **Grantex hosting.** Which base URL is the UAT Grantex (`grantex.test.pinelabs.com` does not resolve; docs also show `api.grantex.dev`)? Does sandbox auto-approve skip the hosted page? How are the agent and API key provisioned for Pine merchants? | Unblocks the consent step; decides whether the demo shows a real consent screen. |
| Q8 | **Idempotency and lifecycle.** Reusing a mandate `Idempotency-Key` returns 500 rather than a replay; is that intended? Can an OTM block be released through the P3P API (`/mpp/v1/revoke`), and is partial capture possible through `/mpp/v1/debit`? Does a failed debit leave the OTM open for retry? | Shapes retry rules and the pause path ("release the block when the terms changed"). |
| Q9 | `POST /api/auth/v1/token` returns a `refresh_token` not in the docs. Is a refresh flow supported, and should it be stored? | Minor; avoids re-auth and confirms secret-handling rules. |

## 8. Source list

- https://www.pinelabs.com/docs/online-payments/ai/p3p , `/ai/p3p/quickstart` , `/ai/p3p/sdks`
- https://www.pinelabs.com/docs/online-payments/one-time-mandate , `/one-time-mandate/faqs` , `/one-time-mandate/integration-steps`
- https://www.pinelabs.com/docs/online-payments/api/authentication/generate-token
- https://www.pinelabs.com/docs/online-payments/hosted-checkout/integration-steps , `/payment-lifecycle/orders`
- https://www.pinelabs.com/docs/online-payments/developer-tools/webhooks/signature-verification , `/webhooks/available-events`
- https://www.pinelabs.com/docs/online-payments/test-card-details (UPI amount-band simulator)
- npm: `p3p-client-sdk@1.3.0`, `p3p-server-sdk@1.3.0`, `@grantex/sdk@0.3.8` / `0.6.0`, `pinelabs-mcp@1.0.6`; PyPI: `pinelabs-online-p3p-client-sdk` / `-server-sdk` 1.3.0 (package source read from the tarballs)
- https://grantex.dev , https://docs.grantex.dev/sdks/go/authorization
- Live probes on 2026-09-19: UAT token, OTM mandate create/status, P3P pay, Orders create (pre_auth true/false), card pre-auth, JWKS and DNS checks for Grantex hosts.
