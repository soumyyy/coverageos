# Pine Labs official-docs answers (2026-09-21)

Sources are pages under https://www.pinelabs.com/docs/online-payments/ read on 2026-09-21. Markers: DOCUMENTED, INFERRED, NOT IN DOCS.
Cross-checked against `services/payments/spike/README.md` (live findings 2026-09-19/20) and `docs/plans/sections/rail-slice-interfaces.md`. No contradictions found; the docs confirm the spike's reading. Where the spike has a live observation that goes beyond the docs, it is cited as "spike".

## Q1. Custom metadata / terms hash / merchant condition on a credential, grant or mandate

**Answer: no field in any P3P/Grantex object is documented as carrying a terms hash or a validity condition. Free-form `merchant_metadata` exists on the Pine order, subscription, plan, customer and (per spike) mandate-create objects, but it is not part of a token or credential and is not shown to bind a payment.**

- P3P security model, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/ai/p3p : "Payment tokens are tied to a specific resource, amount, and expiry. They cannot be replayed, redirected, or reused." The bound fields are resource, amount and expiry only.
- Grantex scopes, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/ai/p3p/sdks : scopes are `mpp:payment:initiate` and pattern `mpp:payment:max_txn_paise:*`; "During customer consent, request a concrete cap such as `mpp:payment:max_txn_paise:50000`." Budget is separate: "Optional: allocate budget (NOT automatic)" via `allocateGrantexBudget({grantId, initialBudget (paise), currency})`.
- Note on the cap scope: the docs say a concrete cap scope can be requested at consent. Our live run (spike 5.1) got `INVALID_SCOPE` for `max_txn_paise:2450000`, so the docs and live behaviour differ (docs: DOCUMENTED; live: contradicts, do not rely on the docs here).
- Grant/consent params in the docs example: `userId, agentId, scopes, redirectUri, expiresIn` (24h in the example). No metadata field. DOCUMENTED (by absence).
- Client `paymentMethod`/context fields in docs: `mobileNumber, paymentMethod, grantexToken` (quickstart also shows `customerReference`). No metadata. DOCUMENTED (by absence).
- Mandate: quickstart `createMandate({customerReference, mobileNumber, amount, paymentMethod})` shows no metadata; spike observed `merchantMetadata` in the SDK and not echoed on status read. NOT IN DOCS for P3P mandates.
- `merchant_metadata` does exist on the OT subscription (https://www.pinelabs.com/docs/online-payments/one-time-mandate/integration-steps: `"merchant_metadata": {"source":..., "case_id":...}`), on Orders (https://www.pinelabs.com/docs/online-payments/api/orders/capture-order: "Arbitrary key-value pairs for merchant use. Maximum 10 pairs, 256 characters each."), on plans and subscriptions (https://www.pinelabs.com/docs/online-payments/api/subscriptions-subscriptions/create-subscription), and in webhook payloads (e.g. `ORDER_AUTHORIZED` at .../webhooks/available-events shows `purchase_details.merchant_metadata`). DOCUMENTED. That is 10 pairs x 256 chars: a 64-hex terms hash fits. Round-trip through webhooks is shown for orders, not for P3P.
- Merchant order reference: `merchant_order_reference` is an idempotency key on Orders (https://www.pinelabs.com/docs/online-payments/api/orders/create-order); `merchant_subscription_reference`, `merchant_presentation_reference`, `merchant_plan_reference` likewise. Per spike, the P3P debit body carries `merchant_order_reference` and `challenge_id`. Docs page for the P3P debit body itself: NOT IN DOCS.
- Conclusion: a Pine-enforced "valid only for these terms" condition is NOT IN DOCS. Our derived binding via the signed challenge `resource` (spike 3.3) remains the only route. Confidence in "no native binding": DOCUMENTED-by-absence.

## Q2. OTM mandate approval in UAT/sandbox; failures/500s

**Answer: the docs give one conditional hint and no test VPA.** Nothing in the docs mentions HTTP 500 on approval.

- Simulator hint, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/one-time-mandate/integration-steps : "In simulator-based non-production testing, no separate bank app or `challenge_url` handling may be required if the simulator marks mandate authorization as successful. For production, follow the authorization behaviour configured for your environment." This describes the raw OT subscription path, not the P3P `createMandate` path. Mandate registration check: "`2xx`, `data.status=PENDING`, `challenge_url` may be present depending on environment."
- Amount bands, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/test-card-details : "UPI transactions in UAT process against real rails, so the amount you send determines the response." 100-50,000 = 200 success; 50,100-60,000 pending; 60,100-70,000 failed; 70,100-80,000 = 404; 80,000+ = 504 timeout. Not stated whether this applies to mandate registration. INFERRED only.
- Test VPA / test mobile for approval: NOT IN DOCS. P3P SDK page says only "the sandbox mobile/test data supports successful debit" without naming any number (https://www.pinelabs.com/docs/online-payments/ai/p3p/sdks, troubleshooting list).
- Failure guidance, DOCUMENTED: "Some sandbox failures may return a generic `failure_reason: "FAILED"`. Share the Pine Labs `order_id`, merchant debit reference/idempotency key, mandate reference, and mobile number with integration support." Support: pgintegration@pinelabs.com.
- Also DOCUMENTED (subscriptions lifecycle, https://www.pinelabs.com/docs/online-payments/subscriptions/how-it-works): a mandate awaiting bank response goes `EXPIRED` after 4 hours; `INACTIVE` when acquirer fails.
- Our live hosted-page 500 (spike 5.0) is not covered by the docs: NOT IN DOCS, escalate.

## Q3. Card pre-authorisation: availability, enablement, insurance restrictions

- Availability, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/payment-lifecycle/orders : "Currently, Pre-authorization is supported only for Cards and PayByPoints." Hosted checkout page: "You can set `pre_auth` as true to use pre-authorization flow for card payments only through hosted checkout." Statuses: `AUTHORIZED` then capture or cancel (only when `AUTHORIZED`). Capture API (https://www.pinelabs.com/docs/online-payments/api/orders/capture-order): "Supports one partial capture per order; any remaining amount is auto-reversed."
- P3P Cards, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/ai/p3p/quickstart : "merchants must support card pre-authorization with subsequent captures executed against the pre-authorization." Card mandate activation is via `checkout_url` plus OTP, then poll to `ACTIVE`.
- Per-merchant enablement: NOT IN DOCS. The Orders/checkout pages describe `pre_auth` as a plain boolean with no enablement step. Our live 422 `PRE_AUTH_DISABLED` (spike 5.0) shows it is a merchant-level switch; who flips it is not documented. Ask Pine (spike Q4).
- Insurance-merchant restrictions: NOT IN DOCS for cards. Card pre-auth hold duration and limits: NOT IN DOCS.
- Docs inconsistency (also in spike): p3p overview says "live on UPI ReservePay and Cards"; quickstart lists OTM as "Available now".

## Q4. Per-transaction caps

- UPI OTM, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/one-time-mandate : "Default transaction cap: Up to ₹1 lakh per mandate for general merchant categories." FAQ 5 (.../one-time-mandate/faqs): "Certain specified segments may support different limits under NPCI frameworks. Confirm the limit enabled for your merchant account before production rollout." Validity up to 60 days. So the cap is category-dependent in principle; whether insurance has a higher limit is NOT IN DOCS. FAQ 14 lists "insurance underwriting" as a suitable use case. Onboarding checklist: "confirm ... approved transaction limits, validity window, supported MCC".
- Subscription/Autopay API field bounds, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/api/subscriptions-plans/create-plan : plan `amount` and `max_limit_amount` "Minimum ₹1 (100), maximum ₹10 lakh (100000000)". These are API bounds, not the NPCI/bank per-mandate ceiling. Actual UPI Autopay per-debit cap by category (e.g. insurance): NOT IN DOCS.
- P3P/Grantex rail cap: no platform-wide cap documented. The cap is the merchant-chosen `mpp:payment:max_txn_paise:<n>` scope plus allocated Grantex budget (sdks page), and for OTM the mandate amount. ReservePay/Cards caps: NOT IN DOCS. Category dependence for P3P: NOT IN DOCS.
- UAT UPI simulator: keep test amounts <= ₹50,000 (see Q2). Consistent with spike section 2.4.

## Q5. Webhooks

- Signature, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/developer-tools/webhooks/signature-verification : headers `webhook-id`, `webhook-timestamp` (unix seconds), `webhook-signature` (`v1,<base64>`). `signedContent = webhook_id + "." + webhook_timestamp + "." + body`; HMAC-SHA256 with the **base64-decoded** secret; base64-encode; compare with the part after `v1,`. Body must be raw/unparsed. "Implementing webhook signature verification is mandatory." Constant-time compare recommended; timestamp window check suggested. Secret is under Settings on the dashboard. Published test vector: id `msg_2nEfCaUDn9fynC9Kz2upo1QSydl`, ts `1728543028`, secret `YWJjMTIzNA==`, body `{"payload":"payload"}`, sig `Ns46HrH+Nfu9dZtBUvSLyrOD5JH0SAGlNo3M5yobfQ=` (matches spike 2.7).
- Retries, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/developer-tools/webhooks/retry-policy (updated 14 Apr 2026): 2XX within 5 seconds counts as delivered; otherwise retried "immediately, after 5 seconds, 5 minutes, 30 minutes, 2 hours, 5 hours, and two additional retries after 10 hours each". `webhook-id` "remains the same when the webhook is resent", so use it as the dedupe key. Ordering is not guaranteed (`ORDER_PROCESSED` may precede `ORDER_AUTHORIZED`).
- Event types, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/developer-tools/webhooks/available-events : `CUSTOMER_*`, `ORDER_AUTHORIZED`, `ORDER_PROCESSED`, `ORDER_CANCELLED`, `ORDER_FAILED`, `PAYMENT_FAILED`, `REFUND_PROCESSED`, `REFUND_FAILED`, `TOKEN_*`, `SUBSCRIPTION_ACTIVATED|PENDING|PAUSED|RESUMED|COMPLETED|CHARGED|HALTED|CANCELLED|REVOKE_FAILED|UPDATED|UPDATE_FAILED`, payout events, settlement events. Envelope `{"event_type", "data"}`.
- OT webhook mapping, DOCUMENTED (table on OTM integration-steps): subscription activated = "Customer mandate authorization succeeds"; subscription charged = "Presentation debit is executed"; presentation failed = "Debit execution fails". Exact event names for presentation pending/failed are not in the events list. P3P-specific events: NOT IN DOCS.
- Webhook URL registration location: NOT IN DOCS on pages read (OTM page says to confirm "webhook configuration" with the account manager).

## Q6. Recurring yearly premium

- Frequency, DOCUMENTED. https://www.pinelabs.com/docs/online-payments/api/subscriptions-plans/create-plan : `frequency` allowed `Day, Week, Month, Year, Bi-Monthly, Quarterly, Half-Yearly, AS, OT, Not Applicable`. So a yearly mandate is `Year`. `AS` = as-presented (variable), `OT` = one-time. Subscriptions overview (https://www.pinelabs.com/docs/online-payments/subscriptions) lists "yearly" as a fixed-frequency example.
- Amount fields, DOCUMENTED: `amount` (recurring), `max_limit_amount` (mandate ceiling; may include a buffer; not needed for AS `amount`), optional `initial_debit_amount` (first charge on top of recurring, "only valid for non-OT frequency"), `trial_period_in_days`, `start_date`, `end_date`. `payment_amount.value` at registration "must match the `max_limit_amount.value`" (https://www.pinelabs.com/docs/online-payments/subscriptions/integration-steps).
- First-debit rules, DOCUMENTED: "The initial debit amount is the first charge applied to your customers to verify the UPI transaction details. Once the transaction is successful, the subscription will be marked as 'ACTIVE.'" "Pine Labs will debit and automatically refund ₹2 if no amount is charged during the mandate registration." Trial: no charge, then `TRIAL` then `ACTIVE`, debits auto-start at trial end.
- Notifications and retries, DOCUMENTED: pre-debit notification at least 24 hours before any debit; for fixed frequency + fixed amount Pine sends PDN and debits automatically; for AS/OT the merchant drives PDN (own API or Pine's Presentation API with 24 h lead). Three automatic retries (10 min, then 1 h) and, after three failures, `HALTED`; merchant can send a new notification and debit. (Retry timing wording differs slightly between the overview and lifecycle pages.) Mandates can be non-revocable; subscriptions are UPI only ("Currently, subscriptions are supported only through UPI").
- Fit to our flow: an OTM (single capture, 60-day validity, 1 lakh default cap) cannot itself cover a yearly renewal; a `Year` Autopay subscription or a fresh OTM per renewal would. Pine per-debit cap for insurance-category Autopay: NOT IN DOCS. A renewal presented above the plan `max_limit_amount` is rejected ("Requested amount exceeds maximum limit", OTM page error table; INFERRED to apply to Autopay).

## Genuinely unanswered by the docs

1. Any Pine-native way to bind a terms hash/condition to a P3P token, Grantex grant or P3P mandate (docs imply none).
2. Test VPA or auto-approve rule for OTM mandate approval in UAT; cause of the hosted-page 500.
3. Whether the UPI amount-band simulator applies to mandate registration and `/mpp/v1/debit`.
4. How card pre-auth is enabled per merchant, and its holds/limits for insurance merchants.
5. Insurance-category limits for OTM (beyond "certain segments may differ") and for UPI Autopay per-debit caps.
6. P3P/Grantex rail cap by category, and P3P-specific webhook events, plus where the webhook URL is registered.
7. P3P debit request/response schema (only inferable from SDK source; see spike).
