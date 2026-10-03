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

The UI does not call an LLM, Pine, Gnani or any payment endpoint. Interactions are
local and reset when switching routes or refreshing. No real consent or identity
verification occurs. Checkout stays disabled in all states: final insurer terms,
bonus transfer, underwriting, identity and a separate payment grant remain
unverified. The changed-terms action uses the same clearly labelled synthetic
variation tested on the portal, never a purported fresh quote.

## Validation

```sh
pnpm --filter web lint
pnpm --filter web build
pnpm --filter web exec playwright install chromium
pnpm --filter web test:e2e
```

The browser checks cover both consent flows, refusal, changed-term invalidation,
source/hand-off consistency, source dialogs, quote trade-offs, paused export and
phone viewport overflow. No test starts a real transaction.

## Integration still required

Replace snapshot read models with authenticated backend responses when those
paths are verified. Keep agent decisions inside the platform, pass through actual
connector evidence and preserve the existing final-terms/payment gate. UI
rehearsal state must never be accepted as an execution grant.
