# Coverage demo UI

The Next.js app provides a case dashboard at `/` and a policyholder view at
`/policyholder`. Both show the synthetic Sharma household, four saved quotes,
continuity trade-offs, a two-step consent rehearsal and source evidence.

## Run

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter web dev --hostname 127.0.0.1 --port 3100
```

Open http://127.0.0.1:3100 or http://127.0.0.1:3100/policyholder.

## What is connected

The UI uses a versioned snapshot generated from the three `docs/round3/kb/`
documents and the recorded paused handoff in
`docs/round3/runs/2026-10-03-checkout-handoff.json`. To refresh those saved
sources after editing the documents, run `pnpm --filter web demo:sync`.

The evidence view links to the saved AgenticOrg recommendation agent. Its seven
observed outcomes are summaries from the recorded 3 October run, not live status
or verbatim transcript exports. The case JSON export includes the exact original
quote amount/hash and separately labelled local UI rehearsal state.

These two case views do not call an LLM, Pine, Gnani or any payment endpoint. Interactions are
local and reset when switching routes or refreshing. No real consent or identity
verification occurs. Checkout stays disabled in all states: final insurer terms,
bonus transfer, underwriting, identity and a separate payment grant remain
unverified. The changed-terms action uses the same clearly labelled synthetic
variation tested on the portal, never a purported fresh quote.

## Connected sandbox checkout

`/sandbox-checkout` is a separate operator rehearsal using the older Test
Flagship fixture (₹52,000). It calls the existing core gate, payments service
and simulated insurer. It does not authorize the Sharma recommendation.

From the repository root, start the complete local stack:

```sh
python3 scripts/dev-rails.py --mode mock
# With the existing private Pine/Grantex credentials:
python3 scripts/dev-rails.py --mode fallback_checkout
```

Mock mode grants simulated consent and completes simulated payments. Fallback
mode uses hosted Grantex approval and Pine UAT checkout, with simulated issuance.
The user supplies the registered callback URL after approval, then enters a
test card only on Pine's hosted page. Keep that callback URL private.

The launcher stores stable operator/gate keys in ignored private data, gives each
mode separate persistence, and restarts only the stack processes it owns.
The UI proxy holds server secrets and uses an HttpOnly run cookie. Backend state
survives restarts; a pending run reads the same order rather than creating another.
Only matching final terms permit an execution attempt. Exported evidence excludes
grant tokens and hosted checkout/consent URLs. This local operator feature is not
production policyholder authentication or an AgenticOrg connector integration.

## Validation

```sh
pnpm --filter web lint
pnpm --filter web build
pnpm --filter web exec playwright install chromium
pnpm --filter web test:e2e
```

The browser checks cover both consent flows, refusal, changed-term invalidation,
source/hand-off consistency, source dialogs, quote trade-offs, paused export and
phone viewport overflow. Three additional tests exercise the actual local mock
backend, changed-term refusal and cross-origin rejection; they skip when real
fallback mode is active. No test starts a real transaction.

## Integration still required

Replace snapshot read models with authenticated backend responses when those
paths are verified. Keep agent decisions inside the platform, pass through actual
connector evidence and preserve the existing final-terms/payment gate. UI
rehearsal state must never be accepted as an execution grant.
