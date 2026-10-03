# CoverageOS

**An insurance agent that acts for the policyholder, and refuses to pay if the contract changed since they said yes.**

Built for The Ken's *Great Rewiring* case-build competition (Product Build track, opening: "Buying the insurance"). Finale: 10 Oct 2026.

## The problem

Indian health insurance is bought once and renewed on autopilot. Every year the policyholder, often an elderly parent, faces the same questions without the means to answer them:

- Is my current policy still good enough, or has it quietly got worse (room-rent caps, co-pays, sub-limits)?
- If I switch, what do I **keep** (the moratorium, the waiting periods I have already served, the bonus) and what **resets**?
- If a better plan exists, is it better *for us*, or just cheaper?

And even when an AI agent can answer, one thing stops people trusting it with the payment: **between "yes" and "paid", the insurer can change the terms**. A payment rail checks the amount. Nothing checks the contract.

## What CoverageOS does

The original decision and payment engine targets health insurance. The new UI adds separate life and health document-review journeys; life recommendations and real insurer quotes are not implemented yet. The target health journey is:

1. **Upload** a policy schedule (PDF or photo). Identity is masked before anything reaches a model.
2. **Reconstruct** the policy from the insurer's official wording and build an *Insurance Memory*: what is covered, since when, for whom.
3. **Continuity Engine** works out, per family member and per sum-insured tranche, what survives a change, what resets and what is uncertain, using IRDAI's rules (60-month moratorium, portability window, waiting periods).
4. **Recommend** Renew, Modify (raise cover or migrate within the insurer) or Port, comparing the current policy with three alternatives. Every option shows **why it was or was not recommended**, and each reason links to its evidence: a page and excerpt of the official document, or a rule and its citation. The recommendation is deterministic; the LLM only writes the explanation, and a validator checks it cannot invent numbers.
5. **Voice confirmation.** Before approval, a Gnani voice call explains the choice to the policyholder in Hindi or English and records their spoken yes or no as evidence.
6. **Contract-conditioned payment.** The user approves exact terms. Right before paying, CoverageOS asks the insurer for the *final* terms and compares them with what was approved:
   - terms match: pay through Pine Labs;
   - terms changed: **pause**, show the exact diff and ask again.
7. **Memory updates** with the new policy version and the next renewal date.

The hero moment: the final policy carries an optional room-rent restriction and a *lower* premium. Pine alone would have paid it, because it was under the cap. CoverageOS stops it, because the contract changed.

## Rails

| Rail | Role |
|---|---|
| **Pine Labs** | Payment. Grantex consent with a spending cap, then the P3P payment protocol. The check-first-then-charge flow is proven live against Pine's sandbox. |
| **Gnani** | Voice. Hindi and Hinglish text-to-speech and speech-to-text for the policyholder confirmation. |

Not in V1: Delhivery, claims (Claim Mode is future vision), live quotes from insurer portals, other insurance lines. The demo insurer is **simulated and labelled as such**, and the demo household is synthetic.

## Architecture

```
apps/web (Next.js :3000)
   |  REST + SSE
   v
services/core (FastAPI :8000)  -- privacy, ingestion, corpus, extraction, memory,
   |                              continuity, decision, explanation, gate, audit, voice
   |-- services/payments (Fastify :8100)     Grantex consent, Pine P3P / checkout
   `-- services/insurer-sim (Fastify :8200)  simulated insurer and P3P merchant
packages/contracts   Pydantic models -> JSON Schema -> TypeScript types (one source of truth)
```

Design rules that hold everywhere:

- Money is integer paise. Dates are ISO. "Today" comes from one clock (`DEMO_TODAY`).
- The continuity, decision, diff and gate modules are pure and deterministic. No LLM inside them.
- The LLM sees masked text only, every call is logged, and a test scans the logs for personal data.
- Every fact carries evidence. "No evidence" is shown as a warning, never hidden.
- No payment without explicit approval, a fresh re-check and a valid gate token.

## Current UI

The main dashboard now provides a five-step onboarding journey for separate life and health document reviews. Add a redacted PDF, verify extracted facts against page references, compare user-supplied documents, and record a follow-up preference. The older synthetic household case is at `/demo`; the connected Pine UAT rehearsal is at `/sandbox-checkout`. See [the UI README](apps/web/README.md) for supported extraction, limits, local startup and hosting requirements.

## Status

| Piece | State |
|---|---|
| Contracts, fixtures, skeleton | done and merged |
| Pine and Gnani access spikes | done: Grantex consent and cap, sandbox checkout payment and Hindi voice all proven live; UPI mandate approval is blocked on Pine's side |
| Rail slice: payment gate, payments service, insurer-sim | in progress |
| Continuity engine, privacy gate, corpus, extraction, decision, web app | planned |

The freeze is 6 Oct 2026. Plans and progress live in `docs/plans/` and `tasks/todo.md`.

## Run it

Prerequisites: [uv](https://github.com/astral-sh/uv), [pnpm](https://pnpm.io), [Node.js](https://nodejs.org), [tesseract](https://github.com/tesseract-ocr/tesseract).

```bash
cp .env.example .env     # add your keys; never commit .env
make setup
make test                # Python and TypeScript tests
make contracts-check     # generated types are in sync
make dev                 # all services
```

## Where to look

- `docs/specs/2026-09-17-coverageos-v1-design.md`: the design (start here)
- `docs/specs/sections/`: one spec sheet per section (S00 to S12)
- `docs/plans/`: the implementation plans; `docs/plans/sections/rail-slice-interfaces.md` fixes how the payment services talk to each other
- `docs/research/`: verified external facts (Pine, IRDAI) and the product corpus shortlist
- `services/payments/spike/README.md`: what we learned from the live Pine and Grantex tests
- `tasks/todo.md`: who is doing what, milestones and open questions

## Working on it

Read [CONTRIBUTING.md](CONTRIBUTING.md). The short version: one section, one branch, one worktree; everything lands on `master` through a pull request with green tests; plain commit messages; secrets stay in `.env`.
