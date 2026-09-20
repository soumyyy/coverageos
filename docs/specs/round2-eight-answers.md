# Round 2: the eight answers

- **Status:** DRAFT for Soumya's sign-off. This is what Round 2 is scored on; the build round comes later. Everything else in the repo (specs, plans, code) must agree with this document, and where it doesn't, this document wins.
- **Marked `[CHECK]`:** a claim we have not verified against a primary source or a live call. Resolve each before submission.
- **Marked `[DECIDE]`:** a choice only Soumya can make.

---

## 1. Outcome (one sentence)

Coverage is accountable for one outcome: **a household's health cover keeps its earned continuity (waiting periods served, moratorium, bonus) through every renewal, modification or port, and money moves only if the final premium and terms are exactly what the household approved.**

## 2. Level of autonomy: **L3**

L3 is "acts on its own inside limits somebody set". The level is set by the most consequential thing the agent does without asking: **it pays**, and it does so on its own after a single approval, inside limits the household set.

| Step | Level | Who decides |
|---|---|---|
| Reads the policy, builds Insurance Memory, evaluates renew / modify / port, ranks options with reasons | L1 to L2 | Agent proposes; the household chooses |
| Explains the choice to the elderly policyholder and records a spoken yes | L2 | Policyholder says yes or no |
| Approves the purchase | Human | The manager (the daughter) approves one specific option at one specific price |
| **Rechecks the insurer's final terms and pays** | **L3** | **Agent, alone, inside the approval's limits:** the terms must hash-match the approved terms, amount at or below the approved amount and the rail cap (₹1,00,000), token lifetime 120 s, one payment per approval, consent from Grantex still valid |
| Anything outside the limits (terms changed, amount higher, consent expired, token stale) | Human | The agent stops, shows the diff and asks again; it never "adjusts and proceeds" |

We deliberately stop at L3. L4 (plan, act, self-check, judged on "got it done") would mean choosing and buying insurance without a named human approval, which is wrong for a regulated product bought for someone's parents. The pause is the feature.

## 3. States: happy flow and unhappy flow

Implemented in S06 (`services/core/app/gate/machine.py`); the diagram is the real transition table.

```mermaid
stateDiagram-v2
    [*] --> approved: household approves one option at one price
    approved --> consent_pending: Grantex consent requested
    consent_pending --> mandate_pending: consent granted
    mandate_pending --> ready: mandate active
    ready --> rechecking: agent asks insurer for FINAL terms
    rechecking --> matched: final terms hash equals approved terms hash
    rechecking --> paused_terms_changed: terms differ (diff shown, NO payment call)
    rechecking --> ready: insurer unreachable (nothing moved)
    matched --> paying: gate token issued (120 s, signed, bound to hash and amount)
    paying --> paid: Pine receipt succeeded
    paying --> payment_failed: Pine failed
    paid --> memory_updated: policy + continuity recorded
    payment_failed --> rechecking: retry (fresh recheck)
    paused_terms_changed --> reapproval_required: household sees the diff
    approved --> cancelled
    consent_pending --> expired
    mandate_pending --> expired
    ready --> expired
    memory_updated --> [*]
```

**Happy flow, household A (synthetic):** upload the policy schedule → privacy masking (only tokens leave the machine) → Insurance Memory → Continuity Engine → 1 current policy + 3 alternatives, each with "why" and evidence → voice confirmation from the father in Hindi → the daughter approves → Grantex consent and payment mandate → recheck → matched → pay → receipt → memory updated with the new policy and its continuity clock.

**Unhappy flows (each has a test or a demo scenario):**

| What goes wrong | What the agent does |
|---|---|
| Insurer changes room-rent terms before payment (hero scenario) | Pause. Print the diff. **Zero payment calls.** Ask for re-approval |
| Port quote comes back with an underwriting loading | Premium above approval, pause, new consent needed |
| Product version revised, informational only | Diff shown as informational; proceeds only if the approved terms hash still matches |
| Father says no, is unclear, or does not answer | Approval is blocked; the fallback is a manager-ticked "confirmed in person" (recorded as evidence) |
| Consent denied or expired | State becomes `expired` or `cancelled`; no money moves |
| Gate token tampered, expired or for a different amount | Payments refuses with `GATE_TOKEN_INVALID` and makes no outbound call |
| Amount above the rail cap | Refused (`AMOUNT_EXCEEDS_RAIL_CAP`) |
| Payment fails | `payment_failed`; retry runs a fresh recheck first |
| Insurer-sim unreachable at recheck | Back to `ready`; nothing moved |
| Unknown facts (e.g. how bonus transfers on migration) | Shown as unknowns the user must acknowledge; never guessed |

## 4. The three rails: what exists, what we must build

### Pine Labs: payments and authorisation (the main rail)

| Leverages (exists) | Must be built (does not exist) |
|---|---|
| P3P agentic payment protocol: HTTP 402, then `P3P-Credential`, then `Payment-Receipt` (built and run against a local merchant) | **The condition itself.** Pine and Grantex authorise an amount and a scope, but there is no primitive that says "pay only if these policy terms still hold". We built it: approval snapshot, terms hash, insurer recheck, signed 120 s gate token verified by payments before any outbound call |
| Grantex consent, per-transaction caps and budgets (live: consent, grant, budget, and an over-cap request blocked) | Binding the consent to the approved terms: today the binding is local (`terms_binding: local`), not in the consent object |
| UPI One-Time Mandate as the intended pay rail | Hosted-checkout fallback that is proven live today (Orders API, card in UAT); OTM approval returns a Pine-side 500 and card pre-auth is disabled on our account, both escalated to Pine `[CHECK: Pine reply]` |
| Orders API hosted checkout, order polling to `PROCESSED` | The simulated insurer's issuance step after payment: `/issue` with idempotency on `payment_ref`, so a paid order always produces exactly one policy |
| Test card and UAT sandbox | Receipt to Insurance Memory: a paid receipt writes the new policy and its continuity clock |

### Gnani: voice (thin household layer)

| Leverages (exists) | Must be built |
|---|---|
| Hindi, English and Hinglish TTS and STT, verified live (about 1 s TTS, 0.3 to 0.7 s STT); realtime STT over WebSocket | The **household confirmation flow**: a fixed, deterministic script built from the recommendation (relationship labels, no names, money in spoken lakh), then question, confirm-back, yes/no |
| Voice agents with outbound calls (Inya platform) | **Attribution**: who spoke, on which channel, the exact script, timestamps, hash of the transcript, masked transcript; stored as evidence linked to the approval |
| Devanagari transcripts for `hi-IN` | A deterministic classifier over Devanagari and Latin yes/no words (no LLM); anything ambiguous counts as "not confirmed" |
| | A server-side bridge, because browsers cannot set the headers Gnani's WebSocket needs, and our key must never reach the browser |

Constraints found: our key works for Speech APIs only; outbound calls need a Platform key, a built agent and a whitelisted number `[CHECK: Gnani office hours]`; Chrome's default WebM is rejected; a third back-to-back call gets 429.

### Delhivery: logistics (out of the core build, answered anyway)

`[CHECK]` We did not build or test against Delhivery, and the points below come from reading the developer portal, not from live calls.

| Could leverage | Would need to be built | Why it is out of V1 |
|---|---|---|
| Serviceability and pickup scheduling, shipment tracking | Policy-document pickup and delivery for households that only hold paper policies; a courier flow for claim documents | Physical logistics does not change whether the household's cover is continuous or whether payment is correct. It matters for the claim journey, which is future vision |

## 5. A fourth rail

**Account Aggregator (Sahamati network).** Today the agent starts from an uploaded PDF, which is the weakest, slowest and least trustworthy step. With consent through an AA, the agent could pull the household's actual policy, premium history and claims history straight from the insurer, with provenance and without upload. `[CHECK: insurance policy data types and insurer FIP coverage under AA]`

It would be built by a licensed AA such as **Finvu** or **Perfios** `[DECIDE]`. A second candidate, for claims rather than intake, is NHCX (the National Health Claims Exchange), which is where cashless claim data between hospitals and insurers is moving.

## 6. How a human interacts with it

- **The manager (the daughter, MEMBER_03)** uses a web app on a laptop or phone. Seven screens, in order:
  1. Upload the policy PDF (or pick the synthetic household).
  2. See the privacy result: what was masked, and confirm the extracted facts.
  3. Insurance Memory: the household, each member, the policy, and what continuity each member has earned.
  4. The recommendation: one current policy and three alternatives; each option shows why it was or was not recommended, every reason opens the evidence (document page and excerpt, or the rule and its IRDAI citation), and unknowns are listed plainly.
  5. Voice confirmation with the policyholder.
  6. Approve one option at one price, then complete the Grantex consent.
  7. The gate: "checking final terms with the insurer", then either **paid** with a receipt, or **paused** with the exact diff and a re-approve button.
- **The policyholder (the father, MEMBER_01, 64)** never opens the app. He talks: the web session plays Hindi speech and listens for yes or no. If voice fails, the manager confirms in person and ticks a box.
- **The demo insurer is simulated and labelled as such**, and the household is synthetic.

## 7. Name

**Coverage.** `[DECIDE]` The repo and code use "CoverageOS". Decide whether the submitted name is "Coverage" or "CoverageOS", and use it everywhere in the deck.

## 8. Which Indian company could build an agent like this

**PolicyBazaar (PB Fintech)** has the best chance: the largest health-insurance distribution in India, the renewal and portability book, insurer integrations, and an existing advisory and claims-assistance business. `[DECIDE]` Runners-up: **Acko** (digital-native insurer, would need multi-insurer neutrality) and **Digit**. What they lack, and we built for, is a neutral, evidence-first household continuity ledger and a payment that is conditional on the final terms: their incentive is to sell, ours is to keep what the household has already earned.

---

## What the build must match (so the answers are true)

| Answer | Where it is enforced |
|---|---|
| Outcome and gate | S06, S07, S10 (rail slice, PRs #5 to #7) |
| L3 limits | S06 approval snapshot, gate token, S07 cap and idempotency |
| Unhappy flows | S06 state machine, S10 scenarios, S11 voice fallback |
| Rails | S07 (Pine), S11 (Gnani); Delhivery only in the deck |
| Interface | S09 web app: **not yet planned or built** |
| Provenance and "why" | S05 recommendation and S03 evidence: **not yet planned or built** |
