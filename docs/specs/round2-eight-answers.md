# Round 2: the eight answers

- **Status:** DRAFT v2 (2026-09-20), rewritten after Soumya's decisions. Round 2 is a paper round: the deadline is **Fri 25 Sep 2026, 11:59 PM IST**, and it is scored on evidence, creativity, clarity, feasibility and thoroughness. Everything else in the repo must agree with this document.
- **Markers:** `[CHECK]` = not verified against a primary source or a live call. `[CONFIRM]` = a product choice drafted by us that Soumya should confirm.
- **Built vs designed:** Where an answer describes behaviour, we say whether it is **built and tested** (the payment gate, payments service, insurer simulator, Gnani speech round trip) or **designed** (everything else). Judges can tell the difference, so we tell them first.

**Decisions taken:** the agent is called **Coverage**. Pine Labs and Gnani are the two rails we use. Delhivery is not used. There is no fourth rail in V1 (upload only); we name the one that would matter as future work. The main interface is a website.

---

## 1. Outcome (one sentence)

Coverage is accountable for keeping a household's health insurance the best fit for its own constraints, year after year, without losing any continuity the household has earned (waiting periods served, moratorium, bonus), and for moving money only when the final premium and terms are exactly what the household approved.

## 2. Level of autonomy: **L2 by default, L3 once the household has set and accepted its constraints**

The level is set by the most consequential thing the agent does without asking anybody.

- **Default: L2.** For every renewal, modification or port, Coverage proposes one specific action with reasons and evidence, and the person says yes or no. Nothing is bought, changed or paid without that yes.
- **What is not a person's judgement is automated, and that is bounded.** After the yes, an execution gate (built and tested) rechecks the insurer's final terms and pays only if they still hash-match what was approved, the amount is within the approved amount and the rail cap (₹1,00,000), the signed token is under 120 seconds old, and consent is valid. Anything else stops the payment and goes back to the person. The gate never chooses; it only refuses.
- **Designed path to L3.** L3 is switched on by the household at the moment they set their preferences and are satisfied with the constraints. On the constraints screen the person states what matters (budget ceiling, minimum cover, room type, hospitals that must stay in network, members that must stay covered) and can then choose "let Coverage act within these limits". Inside them Coverage acts on its own, for example renewing when the premium rises within the stated ceiling and cover, room-rent limit, network and waiting periods are unchanged. Anything outside the limits comes to the person for a yes or no. The choice is opt-in, shown in plain words, and can be turned off at any time. The default is off, which is L2.
- **Why we do not claim L4:** this is a regulated financial product, often bought for someone's parents. An agent that plans, buys and is judged only on "done" would mean nobody is accountable for a wrong policy.

## 3. States: happy flow and unhappy flow

Two state machines: the **year-on-year loop** (designed) and the **payment gate** inside it (built and tested; this is the real transition table from the code).

### 3a. The yearly loop (designed)

```mermaid
stateDiagram-v2
    [*] --> onboarding: upload policy schedule (PDF or photo)
    onboarding --> memory_built: masked, extracted, household confirms fields
    memory_built --> watching: Insurance Memory holds members, policy, continuity per member
    watching --> renewal_window: renewal date within 60 days
    renewal_window --> evaluating: household constraints loaded (budget, cover, hospitals, members)
    evaluating --> recommended: current policy plus 3 alternatives, each with why and evidence
    recommended --> household_review: policyholder hears the choice (voice or text) and says yes or no
    household_review --> approved: one option at one price approved
    approved --> payment_gate: see 3b
    payment_gate --> policy_in_force: paid, receipt, issuance
    policy_in_force --> watching: memory updated, next cycle
    recommended --> watching: renew unchanged is the best fit
    household_review --> recommended: declined, asks again with the objection
    payment_gate --> recommended: terms changed, re-evaluate and re-approve
```

### 3b. The payment gate (built)

```mermaid
stateDiagram-v2
    [*] --> approved
    approved --> consent_pending: Grantex consent requested
    consent_pending --> mandate_pending: consent granted
    mandate_pending --> ready: mandate active
    ready --> rechecking: ask insurer for FINAL terms
    rechecking --> matched: final terms hash equals approved hash
    rechecking --> paused_terms_changed: terms differ, diff shown, NO payment call
    rechecking --> ready: insurer unreachable, nothing moved
    matched --> paying: signed gate token, 120 s, bound to hash and amount
    paying --> paid: Pine receipt succeeded
    paying --> payment_failed: Pine failed
    payment_failed --> rechecking: retry only after a fresh recheck
    paid --> memory_updated: policy and continuity clock recorded
    paused_terms_changed --> reapproval_required: household sees the diff
    approved --> cancelled
    ready --> expired
```

**Happy flow (one year):** upload (year 1 only) → Insurance Memory → 60 days before renewal Coverage re-evaluates against the household's constraints → recommends one option with the reasons and evidence → the policyholder hears it in their own language and says yes → approval of one option at one price → consent → recheck of the insurer's final terms → match → pay → receipt → new policy and continuity clock recorded → back to watching.

**Unhappy flows:**

| What goes wrong | What Coverage does | Status |
|---|---|---|
| Insurer changes room-rent terms before payment (hero case) | Pauses, shows the diff, **zero payment calls**, asks again | built, tested |
| Port quote comes back with an underwriting loading, premium above approval | Pauses, needs new consent | built, tested |
| Product version revised in a way that does not touch approved terms | Shown as informational; proceeds only if the approved hash still matches | built, tested |
| Token tampered, expired or for another amount | Payments refuses with no outbound call | built, tested |
| Amount above the rail cap | Refused | built, tested |
| Payment fails | `payment_failed`; retry only after a fresh recheck | built, tested |
| Insurer unreachable at recheck | Back to `ready`; nothing moved | built, tested |
| Policyholder says no, is unclear, or does not answer | Approval is blocked; the fallback is an in-person confirmation recorded as evidence | designed, spec and plan written |
| Uploaded fields are low-confidence | Household confirms each flagged field before anything is evaluated | designed |
| Facts nobody knows (for example how bonus transfers on migration) | Listed as unknowns the household must acknowledge; never guessed | designed, engine built |
| Portability window closed or late (30 to 60 days rule), renewal grace period (30 days) | The recommendation excludes ports that are no longer allowed and says why | designed, rules built |
| No alternative beats the current policy | Recommends "renew unchanged" and shows why | designed |

## 4. The three rails: what exists, what must be built

### Pine Labs: payments and authorisation (main rail)

Sources: Pine's official docs, `docs/research/2026-09-21-pine-doc-answers.md`, and our own live UAT runs (`services/payments/spike/README.md`).

| Leverages (exists) | Must be built (does not exist) |
|---|---|
| P3P: HTTP 402 → `P3P-Credential` → `Payment-Receipt` (built against a local merchant) | **A payment that is conditional on the terms.** Pine binds a token to a resource, an amount and an expiry, and nothing else (documented). Free-form `merchant_metadata` exists on orders, plans and subscriptions (10 pairs of 256 characters on an order) but not on grants or credentials. So nothing says "valid only if these policy terms still hold". We built the missing layer: approval snapshot, terms hash, insurer recheck, and a signed 120 s gate token that payments verifies before any outbound call. The terms hash also travels in order metadata for the audit trail, but enforcement stays with us |
| Grantex consent, per-transaction caps, budgets (live: consent, grant, budget, and an over-cap request was blocked) | The terms binding inside the consent object. Today it is enforced by us (`terms_binding: local`). Also a documented-versus-actual gap: Pine's SDK page says a concrete cap scope such as `mpp:payment:max_txn_paise:50000` can be requested at consent, but our live run was refused with `INVALID_SCOPE`, so we cap in our own layer |
| Orders API hosted checkout with order polling (live: paid with the UAT test card); webhooks with a documented signature, retries (0 s, 5 s, 5 min, 30 min, 2 h, 5 h, twice at 10 h) and a stable `webhook-id` for de-duplication | The insurer side of "pay then issue": an idempotent issuance keyed to the payment reference, so a paid order produces exactly one policy |
| Subscription plans with `frequency: Year`, a separate first-debit amount, a 24-hour pre-debit notice and three automatic retries before the mandate is halted (documented) | **A yearly renewal path.** A One-Time Mandate is a single capture with 60-day validity, so it cannot cover a yearly renewal on its own; renewals must use the plan and subscription route. We have not tested it live |
| UPI One-Time Mandate, default cap ₹1 lakh for general merchant categories; "certain specified segments" may differ (documented) | OTM approval returned a Pine-side internal error on the hosted page in UAT, which the docs do not mention, and card pre-auth is disabled for our test merchant (a merchant-level switch), so today we use hosted checkout. Our questions to Pine: how an OTM is approved in UAT, who enables pre-auth, and the insurance-category limits |
| | A payment record that flows back into memory, so next year's evaluation starts from what was really bought |

### Gnani: voice (accessibility and confirmation layer)

Sources: Gnani's official docs, `docs/research/2026-09-21-gnani-doc-answers.md`, and our own live runs (`services/voice/spike/README.md`).

| Leverages (exists) | Must be built (does not exist) |
|---|---|
| Speech-to-text and text-to-speech in the same 10 Indian languages (Bengali, English, Gujarati, Hindi, Kannada, Malayalam, Marathi, Punjabi, Tamil, Telugu), plus Hinglish text-to-speech; measured about 1 s to speak and 0.3 to 0.7 s to transcribe; realtime streaming (live) | **A verifiable spoken confirmation**: a fixed script generated from the recommendation, a question, a confirm-back, a yes/no classification with no LLM, all stored as evidence linked to the approval |
| Voice agents that place outbound calls to whitelisted numbers; a fixed greeting and end message; a webhook that can supply the exact greeting per call (documented) | An LLM-free middle. Between greeting and end, a Gnani agent is prompt-driven, and DTMF works only through a prompt signal. We found no say-node or switch to disable generation, so a fixed yes/no question mid-call still relies on a prompt. That is why we run our own turn-taking on Gnani's speech APIs instead |
| Recognition in the person's own language, which is what makes the layer usable by older people and by people who cannot comfortably read or type | **Attribution**: who answered, on which channel, the exact script played, timestamps, a hash of the transcript, masked transcript |
| On-premise, air-gapped and edge deployment is offered to enterprises (documented as marketing) | Browser microphone access. The streaming endpoint takes raw audio with settings in upgrade headers a browser cannot send, and REST does not accept Chrome's default WebM, so a server-side bridge is required and the key stays server-side. We found no downloadable small local model, and Gnani's own model card says inference runs on their servers |

Limits we found: our key covers the Speech APIs only and outbound calls need a separate Platform key, a built agent and a whitelisted number (the docs never say where the Platform key is generated); a third back-to-back call is rate-limited and no numbers are published; the Speech privacy policy covers website and account data only, so audio and transcript retention is unstated; the free-credit offer we found is a launch blog for early adopters that may already have expired `[CHECK: Gnani]`.

### Delhivery: logistics (not used)

Coverage is paperless by design (upload or photo in, digital receipt out), so there is nothing to ship. We read the developer documentation to be sure: it covers serviceability, pickup, tracking, reverse pickup and address verification for e-commerce shippers, but does not offer consent-bound pickup, custody attestations or signed delivery proof (`docs/research/2026-09-20-delhivery-rail.md`, some detail pages `[CHECK]`). We do not build against it in V1.

## 5. A fourth rail

**Yes, one rail would make Coverage much more effective: authoritative insurance data, free to the household and easy to consent to.** Everything starts from what the household uploads (a PDF or photo), which is the slowest and least trustworthy step. Two government-linked routes exist today and one is coming:

| Route | What it gives | Cost and effort | Status |
|---|---|---|---|
| **Insurance Repository e-Insurance Account (eIA)**, regulated by IRDAI, run by repositories such as NSDL's National Insurance Repository and CAMS's Bima Central | Life, health and general policies in one account: status, commencement, expiry, terms, and a downloadable policy copy, per IRDAI's own FAQ | Free of charge for the policyholder; opened with KYC and active within about 24 business hours per CAMSRep | Exists. Covers policies issued electronically by insurers who have signed up; a public API for third parties is `[CHECK]` |
| **DigiLocker** (government) | Insurance policies issued by participating insurers (for example Acko, via API Setu), fetched with the user's consent | Free to the citizen; third parties integrate through DigiLocker's partner APIs `[CHECK: which health insurers, and partner onboarding]` | Exists, insurer-dependent |
| **Bima Sugam** (IRDAI-backed marketplace, run by Bima Sugam India Federation) and the proposed Public Insurance Registry | Compare, buy, service and settle policies on a common platform, in standardised products | Intended to be free to use | **Not yet available to consumers.** Repeatedly delayed since 2022; health products were planned for August and the regulator said in June 2026 that products should go live by the end of September `[CHECK: status]` |

What this would change: the upload step disappears (the household consents and Coverage reads the policy from the repository or DigiLocker), and next year's evaluation starts from what the insurer actually holds. The eIA and DigiLocker give us the **policy in force**. They do not give us **current market terms and prices**, and "the best policy for your constraints" needs those. That is the part Bima Sugam is meant to provide: binding quotes as structured, standardised terms. Our payment gate is already built to consume exactly that: it compares final terms to approved terms.

**Scope: upload only, in V1 and for the build round. Both government routes are future work.** The household can download its policy from its insurer or its e-Insurance Account and upload it, which gives the same data with no integration and no KYC on our side. DigiLocker is the natural next step (documented consent flow, but it needs registration as a requester organisation). A direct eIA integration depends on a repository API and an agreement we do not have `[CHECK]`. Who we would want to build it: the repositories (NSDL, CAMS) and IRDAI's Bima Sugam for the data, because they are neutral and regulated; no commercial insurer or aggregator, for the reason in question 8.

## 6. How a human interacts with it

**The main interface is a website.** No age-based split: the person the product serves is anyone managing health insurance for themselves or their family, most often an older policyholder who is looking after their own cover. A family member can be added as a helper, but nothing requires one. Screens:

1. **Bring the policy in:** upload the schedule (PDF or photo). The household can download it from its insurer or its e-Insurance Account first. The demo uses the synthetic household. Fetching it directly with consent is future work (see question 5).
2. **Privacy result:** what was masked, what was extracted, and a confirm step for each low-confidence field.
3. **Insurance Memory:** members, the policy, and the continuity each member has earned (waiting periods served, moratorium, bonus).
4. **Constraints:** budget, minimum cover, room type, hospitals that must stay in network, and the switch that lets Coverage act inside them (off by default).
5. **Recommendation:** the current policy and three alternatives; every option says why it was or was not recommended, every reason opens its evidence (document page and excerpt, or the IRDAI rule and citation), and unknowns are listed plainly.
6. **Approval and consent:** approve one option at one price, then the Grantex consent.
7. **The gate:** "checking the insurer's final terms", then either **paid** with a receipt, or **paused** with the exact diff and a re-approve button.

**Voice is an accessibility layer on the same website, not a separate product.** The recommendation can be read aloud and confirmed by voice in the person's own language (Gnani's local-language models), for people who cannot comfortably read or type, including people with visual or linguistic difficulties. In V1 voice covers the explain-and-confirm step (designed and specified); a voice-first walkthrough of the rest is a later step. The demo insurer is simulated and labelled, and the household is synthetic.

## 7. Name

**Coverage.**

## 8. Which Indian company has the best chance of building an agent like this

**PolicyBazaar and Acko** are the two companies best equipped to build it: PolicyBazaar has the insurer integrations, quotes across insurers and the renewal and portability book; Acko is API-native and already runs the whole insurer stack. **They are also the two least likely to,** because the product works against their revenue: they earn on selling and renewing a policy, while Coverage's job is to tell a household to keep the policy it has, cut cover it does not need, or port away and take its earned waiting periods with it. Every port Coverage recommends is lost premium for the insurer it leaves. That misalignment is why this agent should sit outside both, paid by the household, with these companies as data and distribution partners rather than owners.

---

## What the build must match, so these answers are true

| Answer | Where it lives |
|---|---|
| Conditional payment, gate states, unhappy flows | Built and merged: gate, payments, insurer simulator (`services/core/app/gate`, `services/payments`, `services/insurer-sim`) |
| Continuity rules and IRDAI citations | Engine specified and planned (S04) |
| Voice confirmation | Spec and plan written (S11); Gnani speech round trip proven live |
| Website, upload, memory, recommendation with evidence | **Not built or planned yet** |
| Year-on-year loop and constraints | **Designed here only** |
