# S07 live smoke runbook (manual, needs keys)

Nothing here runs in `make test`. Output goes to `services/payments/evidence/` (gitignored). Never commit it, and never paste a token, checkout URL or card number into an issue or PR.

## Prerequisites
- Repo-root `.env` with `PINE_CLIENT_ID`, `PINE_CLIENT_SECRET`, `PINE_MERCHANT_ID`, `GRANTEX_API_KEY`, `GRANTEX_AGENT_ID`, `GATE_HMAC_SECRET`, `GRANTEX_REDIRECT_URI` (an HTTPS URL registered on the Grantex agent), optional `GRANTEX_PRINCIPAL_ID`.
- One passkey registered for the principal (Grantex account is live mode): see `spike/grantex-passkey-console.js`.
- Register the redirect URI on the agent once: `node --env-file=../../.env spike/grantex-consent.mjs` does it and prints a consent URL you can ignore.
- Pine's UAT test card details: https://www.pinelabs.com/docs/online-payments/test-card-details (the 3-D Secure OTP is not published; the spike found `123456` worked in UAT). Use only test cards.

## A. `fallback_checkout` (proven live 2026-09-20)
1. `cd services/payments && PINE_MODE=fallback_checkout pnpm test:sandbox --dir test/sandbox fallback-smoke` (loads `.env` via `node --env-file` if you export it first: `set -a; . ../../.env; set +a`).
2. The test prints a Grantex consent URL. Open it, approve with the passkey. If your callback is HTTPS-tunnelled to :8100, you are done; otherwise copy `code` from the address bar of the landing page and run the printed `curl -X POST .../consents/<id>/exchange` command.
3. The test creates the no-op mandate, mints a gate token, calls `POST /payments/execute` and prints a checkout URL. Expect HTTP 202 and a pending receipt.
4. Open the checkout URL, pay with the UAT test card, complete the 3-D Secure page.
5. The test polls `GET /payments/:id` every 2 s for 180 s. Expected: `succeeded`, one `/issue` call.
6. Evidence: `services/payments/evidence/fallback-checkout-receipt.json` (secrets stripped, checkout URL query removed). Failure signs: order stays `ATTEMPTED` (card declined, retry on the same order), `PINE_AUTH_FAILED` (keys), `GRANTEX_ERROR` with `INVALID_SCOPE` (agent scopes).

## B. `sandbox` (OTM, NOT blocking)
1. `PINE_MODE=sandbox PINE_TEST_MOBILE=<test mobile> SMOKE_QUOTE_REF=<ref> SMOKE_TERMS_HASH=<sha256:..> pnpm test:sandbox --dir test/sandbox otm-smoke` with the insurer-sim running in sandbox mode.
2. Same consent step. The mandate is created (PENDING). Opening Pine's approval page currently fails with a Pine-side 500 (open with Pine). If it ever reaches ACTIVE, the test executes the P3P cycle and writes `evidence/pine-sandbox-receipt.json`; otherwise it records `evidence/otm-mandate.json` and skips.

## Decision date
If OTM approval is not fixed by 24 Sep, the demo runs `fallback_checkout`; stage fallback for consent is `PINE_MODE=mock`.
