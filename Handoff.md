# CoverageOS V1 — Build Handoff Spec

## 0. What we are building

**CoverageOS** is a policyholder-side health-insurance agent for Indian households.

V1 is deliberately narrow:

> A user uploads their current health-insurance policy or renewal document. CoverageOS privately reconstructs the policy, compares it against a curated set of real alternatives, checks continuity implications, and recommends one of three actions: **Renew, Modify/Migrate, or Port**. If the user approves, the system can proceed to a bounded payment flow through Pine Labs.

This is **not** a generic insurance marketplace, chatbot, claims product, or all-in-one financial assistant.

The product should feel like a **persistent insurance operator working for the policyholder**, not a seller.

---

# 1. Competition context

This is being built for **The Ken — The Great Rewiring / Case-Build Competition 2026**.

We cleared Round 1 with the opening:

> **Buying the insurance**

The insight that got us through was approximately:

> People do not stay with the same insurer only because they are satisfied. Insurance accumulates history: waiting periods, disclosures, claims and continuity. That makes switching feel risky. Our agent should therefore preserve and prove continuity, not simply find a cheaper policy.

Round 2 is about **assembling the agent on the real rails**.

The three competition rails are:

- **Pine Labs** — payments / delegated payment execution
- **Gnani** — voice interface
- **Delhivery** — logistics

For CoverageOS V1:
- **Pine Labs is the primary rail**
- **Gnani is secondary / later**
- **Delhivery is peripheral and should not be forced into the product**

---

# 2. Product thesis

The current insurance experience is fragmented across:

- policy schedules
- renewal notices
- policy wordings
- disclosures
- insurer communication
- claims history
- waiting periods
- portability rights
- policy versions
- add-ons
- premiums
- family members

The customer often has to reconstruct this context every year.

CoverageOS should maintain a structured, persistent **Insurance Memory** so that every future action starts from the accumulated history rather than from zero.

The key distinction:

> Existing marketplaces primarily help users discover and transact. CoverageOS continuously represents the policyholder and preserves the history required to make safe future decisions.

---

# 3. V1 target user

Primary persona:

> The 25–45-year-old family member who quietly manages health insurance for themselves and/or their dependants.

This person may not be the actual policyholder.

Example:
- father is policyholder
- mother is insured
- son/daughter finds the PDF, checks renewal, compares options, pays premium, tracks claims

CoverageOS should model the **household**, not only a single account owner.

---

# 4. V1 scope

## INCLUDE

### Insurance category
- Indian retail health insurance only

### Product types
Initially support:
- individual health indemnity policies
- family floater health indemnity policies

### Inputs
- policy PDF
- renewal notice PDF
- policy schedule
- screenshot / image containing policy details

### Outputs
One of:
- **RENEW**
- **MODIFY / MIGRATE**
- **PORT**

### Core capabilities
- privacy masking before AI processing
- detect insurer / product / UIN
- reconstruct policy from schedule + policy wording
- structured policy extraction
- continuity analysis
- comparison against curated alternatives
- source-level evidence / citations
- explicit human approval
- final contract re-check
- Pine Labs sandbox payment
- update Insurance Memory after execution

---

# 5. Explicit non-goals for V1

DO NOT build these unless explicitly requested later:

## No email integration
Do not connect Gmail, Outlook, or scrape the user's inbox.

## No claims execution
Claim Mode is vision only.

We may show:
- how existing Insurance Memory would later help during hospitalisation / claims

We do NOT build:
- claim filing
- cashless preauthorisation
- reimbursement claims
- grievance escalation
- Bima Bharosa integration

## No life insurance
## No motor insurance
## No employer group health insurance
## No critical illness lump-sum products
## No top-up / super top-up comparison initially
## No all-insurer live quote aggregator
## No Policybazaar scraping
## No Ditto scraping
## No authenticated insurer-portal scraping
## No CAPTCHA automation
## No browser agents logging into insurers
## No medical diagnosis
## No autonomous medical advice
## No fully autonomous policy switching
## No payment without explicit user approval
## No changing medical disclosures without explicit user action

Keep the V1 very focused.

---

# 6. Policy acquisition / onboarding

The user should not have to manually enter 20–30 fields.

The primary onboarding flow:

```text
Add your health insurance

[ Upload policy ]
PDF / Image / Screenshot

[ Upload renewal notice ]
PDF / Image / Screenshot

Future:
[ DigiLocker ]
[ e-Insurance Account ]
```

No email option in V1.

The user may upload only a one-page policy schedule / renewal document.

If that document contains:
- insurer
- product name
- UIN
- sum insured
- member details
- premium
- renewal date

CoverageOS should use the UIN/product identifier to retrieve the **generic policy wording** from the policy corpus.

Conceptually:

```text
USER POLICY SCHEDULE
personalised information
        +
IRDAI / INSURER POLICY WORDING
contract rules
        ↓
COMPLETE POLICY MODEL
```

---

# 7. Policy data source strategy

## Canonical source

Use regulator-backed / official insurer documents wherever possible.

Preferred hierarchy:

1. **IRDAI health insurance product registry / official product documents**
2. Official insurer policy wording
3. Official insurer product brochure
4. Official insurer quote / renewal output
5. User-uploaded policy schedule

Avoid using:
- aggregator marketing pages as canonical contract truth
- unofficial blog summaries as the policy source

---

# 8. Alternative policy corpus

Do not attempt to cover the full Indian market in V1.

Start with:

- **5–7 insurers**
- **8–12 retail health policies**
- only active policies
- manually curated / validated corpus initially

Each product should store:

```json
{
  "insurer": "",
  "product_name": "",
  "uin": "",
  "version": "",
  "effective_date": "",
  "source_url": "",
  "policy_wording_path": "",
  "brochure_path": "",
  "status": "active"
}
```

The corpus must be version-aware.

Never compare a user's policy to a stale policy wording without marking the version.

---

# 9. Insurance Memory

Insurance Memory is the structured persistent state of the household.

It should include:

## Household
- member IDs
- relationship
- age
- sex only if needed for policy logic
- city
- household role
- who manages the policy

## Policy
- insurer
- product
- UIN
- policy number token
- policy type
- commencement date
- renewal date
- policy tenure
- sum insured
- premium
- member mapping
- riders / add-ons
- current version

## Continuity
- coverage since
- previous insurer(s)
- waiting-period credits
- PED waiting-period state
- moratorium state
- NCB / bonus
- migrated / ported status
- relevant historical policies

## Claims
Only store claim-history metadata if present in source data:
- claim count
- claim dates
- amount
- status

Do not build claim processing.

## Evidence
Each extracted fact should retain provenance.

---

# 10. Privacy architecture

Privacy is a core requirement.

Do not send raw policy documents directly to the reasoning layer if avoidable.

Architecture:

```text
RAW POLICY
    ↓
LOCAL / TRUSTED PARSER
    ↓
PII DETECTION
    ↓
TOKENISE / REDACT
    ↓
SAFE STRUCTURED DOCUMENT
    ↓
AI / REASONING
```

## PII to remove or tokenise

- full name
- phone number
- email
- policy number
- full postal address
- PAN
- Aadhaar
- bank details
- signatures
- exact identifiers

Example:

```text
Soumya Maheshwari → MEMBER_01
Policy 123456789 → POLICY_01
9876543210 → PHONE_01
Full address → Mumbai
Aadhaar → REDACTED
```

## Data that can remain if required for insurance logic

- age
- relationship
- sex if policy-relevant
- city
- sum insured
- premium
- policy tenure
- declared condition category
- waiting-period state
- coverage start date
- claims metadata

Important terminology:

Call the result **de-identified / pseudonymised**, not fully anonymous.

Insurance and medical information may still be indirectly identifying.

## Identity vault

The mapping:

```text
MEMBER_01 = real person
```

must live separately from the reasoning store.

Prefer:
- encryption at rest
- separate table / store
- minimum access
- do not expose mapping to the LLM

---

# 11. Provenance model

Every important extracted value must know where it came from.

Suggested structure:

```json
{
  "field": "copay",
  "value": "20%",
  "source_type": "policy_wording",
  "document_id": "DOC_002",
  "page": 31,
  "clause": "7.2",
  "raw_excerpt": "...",
  "confidence": 0.99
}
```

Sources should be categorized as:

- `user_document`
- `official_policy_wording`
- `official_brochure`
- `regulatory_rule`
- `external_quote`
- `user_input`
- `agent_inference`

Never present an agent inference as a contract fact.

---

# 12. Canonical policy schema

The exact schema should be frozen early.

Initial fields:

1. insurer
2. product name
3. UIN
4. product version
5. policy type
6. sum insured
7. annual premium
8. renewal date
9. commencement date
10. policy tenure
11. insured members
12. room-rent eligibility / restriction
13. co-pay
14. deductible
15. PED waiting period
16. specific waiting periods
17. restoration benefit
18. no-claim bonus / cumulative bonus
19. disease-specific sublimits
20. procedure-specific sublimits
21. pre-hospitalisation coverage
22. post-hospitalisation coverage
23. day-care coverage
24. domiciliary coverage
25. consumables treatment
26. major exclusions
27. network hospital relevance
28. migration rules
29. portability rules
30. continuity credits
31. moratorium status / tenure
32. relevant add-ons / riders

Do not score a policy before these fields and evidence are sufficiently populated.

---

# 13. Continuity Engine

This is one of the most important components.

It should be partly deterministic.

The LLM may explain continuity implications, but the LLM should NOT invent or freestyle continuity rules.

The engine should evaluate things such as:

- PED waiting-period credit
- specific waiting-period credit
- policy tenure
- moratorium credit
- NCB / cumulative bonus
- migration eligibility
- portability timing
- same-insurer vs new-insurer movement
- continuity risk
- underwriting uncertainty

Potential output:

```json
{
  "continuity_status": "at_risk",
  "portable_credits": [
    "PED_WAITING_PERIOD",
    "SPECIFIC_WAITING_PERIOD",
    "MORATORIUM_TENURE"
  ],
  "unknowns": [
    "TARGET_INSURER_UNDERWRITING"
  ],
  "risk_level": "medium"
}
```

---

# 14. Decision engine

There are three recommendation outcomes.

## 1. RENEW

Current policy remains suitable enough.

Possible reasons:
- no material coverage issue
- good accumulated continuity
- switching adds unnecessary risk
- competing products offer insufficient improvement
- premium increase is still acceptable

## 2. MODIFY / MIGRATE

Stay within the current insurer but change something.

Examples:
- increase sum insured
- change product
- change deductible
- add/remove relevant rider
- migrate to another product within same insurer

Internally distinguish:
- policy modification
- formal migration

User-facing term can remain simpler.

## 3. PORT

Move to another insurer.

Port only when:
- material product improvement exists
- continuity implications are understood
- the benefit justifies the switching risk
- key unknowns are surfaced
- human explicitly approves

---

# 15. Comparison logic

Do not build a generic weighted score like "Policy A = 91/100" unless the weighting logic is transparent and defensible.

Prefer:

```text
CURRENT POLICY

Strengths
- no co-pay
- 8 years continuity
- good restoration

Weaknesses
- room restriction
- premium increased
- preferred hospital absent

Alternative A

Improves
- room eligibility
- network

Worsens
- 10% co-pay

Continuity
- transferable subject to rules / underwriting

Price impact
+ ₹X / year
```

Then recommendation:

```text
RECOMMENDATION: RENEW

Why:
1. Alternative saves only ₹3,200/year
2. Introduces 10% co-pay
3. Current policy has 8 years accumulated continuity

Main downside:
Room eligibility remains limited

Confidence:
High

Unknowns:
1
```

---

# 16. Policy comparison constraints

Some criteria are hard constraints.

Examples:
- preferred hospital must be in network
- no co-pay for parent >60
- budget ceiling
- minimum sum insured
- no room-rent cap

Others are preferences:
- lower premium
- better restoration
- larger network
- shorter waiting period

Do not mix hard constraints and preferences into one opaque score.

---

# 17. Pricing strategy

Policy wordings are public.

Personalised live premiums are not uniformly available through a single open API.

For V1:

- use actual official insurer quote journeys where practical
- capture a small set of real quote snapshots
- store timestamp
- mark quotes as time-sensitive
- do not reverse-engineer protected APIs unless explicitly approved
- do not promise full-market live pricing

A quote record might be:

```json
{
  "product_uin": "",
  "premium": 41830,
  "members": ["MEMBER_01", "MEMBER_02"],
  "sum_insured": 2000000,
  "quote_date": "2026-09-17",
  "source": "official_insurer_quote",
  "valid_until": null
}
```

---

# 18. Pine Labs integration

Pine Labs is the core Round 2 rail.

Use Pine P3P / sandbox for:

- user mandate
- bounded spend authorization
- agent-initiated payment
- payment state
- receipt

CoverageOS innovation:

## Contract-conditioned payment

A payment should proceed only if the final insurance contract still matches what the user approved.

Before payment, re-check:

- premium
- insurer
- product
- sum insured
- co-pay
- waiting-period implications
- material exclusions
- relevant coverage terms
- continuity assumptions

Concept:

```text
USER APPROVES
     ↓
APPROVED POLICY SNAPSHOT
     ↓
FINAL CONTRACT / QUOTE
     ↓
TERM DIFF
   /       \
NO          YES
↓            ↓
PAY        PAUSE
             ↓
       ASK USER AGAIN
```

This is central.

Do not reduce the Pine integration to a generic "Pay now" button.

---

# 19. Human approval boundaries

The system may autonomously:

- parse documents
- retrieve policy wording
- compare products
- identify issues
- calculate continuity state
- prepare recommendation
- prepare payment
- monitor renewal timeline

Explicit approval required before:

- switching insurer
- changing major coverage
- changing disclosures
- submitting medical declaration
- binding new policy
- paying premium
- cancelling policy

---

# 20. Gnani

Not core V1.

Do not spend early engineering effort here.

Later / optional Round 2 enhancement:

- Hindi / Hinglish voice interaction
- household accessibility
- elderly users
- users who cannot comfortably navigate apps
- ask CoverageOS questions by voice
- explain recommendation
- relay approval request to managing family member

Example future use:

```text
Parent:
"Mera insurance agle mahine renew ho raha hai, kuch karna hai?"

CoverageOS:
"Premium badha hai aur ek condition change hui hai.
Maine Soumya ko review ke liye bhej diya hai."
```

Do not make Gnani the core product.

---

# 21. Delhivery

Delhivery has no core role in V1.

Potential later use:
- physical document pickup
- medical document logistics
- legacy KYC paperwork

Do not force Delhivery into the architecture just to check a box.

If the competition requires use of every rail, implement the smallest meaningful use only.

---

# 22. Claim Mode

Vision only.

We may demonstrate / explain:

```text
Hospitalisation
      ↓
Insurance Memory identifies policy
      ↓
Network / cashless route
      ↓
Required document checklist
      ↓
Claim state
      ↓
Escalation if needed
```

Do not implement claims in the V1 backend.

Insurance Memory should be designed so claims can later plug into it.

---

# 23. Suggested system architecture

```text
                        FRONTEND
                           │
                     POLICY UPLOAD
                           │
                           ▼
                    PRIVACY GATE
                           │
              ┌────────────┴────────────┐
              │                         │
        IDENTITY VAULT           SAFE DOCUMENT
                                        │
                                        ▼
                               POLICY EXTRACTOR
                                        │
                              detect product / UIN
                                        │
                          ┌─────────────┴─────────────┐
                          │                           │
                    USER POLICY                 POLICY CORPUS
                          │                     IRDAI/insurer
                          └─────────────┬─────────────┘
                                        ▼
                                INSURANCE MEMORY
                                        │
                              CONTINUITY ENGINE
                                        │
                                POLICY COMPARATOR
                                        │
                                  DECISION ENGINE
                                  /      |      \
                              RENEW   MODIFY    PORT
                                        │
                                 HUMAN APPROVAL
                                        │
                               FINAL TERM RE-CHECK
                                  /             \
                              MATCH            CHANGED
                                │                 │
                              PINE              PAUSE
                                │                 │
                             PAYMENT         RE-APPROVAL
                                │
                                ▼
                         INSURANCE MEMORY
                              UPDATED
```

---

# 24. Suggested backend modules

Possible layout:

```text
backend/
  app/
    api/
      upload.py
      policies.py
      comparison.py
      recommendations.py
      payments.py

    privacy/
      pii_detector.py
      tokenizer.py
      identity_vault.py

    ingestion/
      pdf_parser.py
      image_parser.py
      uin_detector.py

    policy_corpus/
      registry.py
      fetcher.py
      versioning.py

    extraction/
      policy_extractor.py
      schema.py
      provenance.py

    memory/
      household.py
      policies.py
      continuity.py

    decision/
      constraints.py
      continuity_engine.py
      comparator.py
      recommendation_engine.py

    payments/
      pine_client.py
      approval_snapshot.py
      contract_diff.py

    llm/
      prompts.py
      structured_output.py
      explanation.py
```

Do not over-engineer orchestration before the basic deterministic flow works.

---

# 25. Suggested database entities

Minimal:

```text
User
Household
HouseholdMember
IdentityToken
Policy
PolicyVersion
PolicyDocument
PolicyField
PolicyEvidence
CoverageContinuity
PolicyQuote
Comparison
Recommendation
Approval
PaymentMandate
Payment
AuditEvent
```

---

# 26. Audit log

CoverageOS should have an immutable-ish audit trail.

Example:

```text
14:03 policy uploaded
14:03 PII masked
14:04 UIN detected
14:04 official wording matched
14:05 27 fields extracted
14:05 3 low-confidence fields flagged
14:07 continuity calculated
14:08 8 alternatives screened
14:09 3 alternatives shortlisted
14:10 recommendation = RENEW
14:12 user approved
14:13 final terms rechecked
14:13 payment initiated
14:14 payment successful
14:14 Insurance Memory updated
```

This improves trust and demo quality.

---

# 27. Model / AI responsibilities

Use AI for:

- OCR cleanup if needed
- document classification
- policy field extraction
- clause interpretation
- semantic matching
- difference explanation
- summarisation
- ambiguity detection
- natural-language recommendation explanation

Avoid using AI alone for:

- regulatory continuity logic
- payment conditions
- approval state
- policy version identity
- core arithmetic
- hard constraints
- permission enforcement

---

# 28. MVP demo flow

The final demo should be extremely simple.

## Scene 1 — Upload

User uploads current health policy schedule.

## Scene 2 — Privacy

CoverageOS shows:

```text
Detected and protected:
✓ name
✓ phone
✓ policy number
✓ exact address

Retained for analysis:
✓ age
✓ relationship
✓ sum insured
✓ policy tenure
✓ relevant declarations
```

## Scene 3 — Reconstruct

CoverageOS identifies:
- insurer
- product
- UIN
- current wording

Insurance Memory is created.

## Scene 4 — Audit

CoverageOS finds:
- current strengths
- current weaknesses
- continuity value
- upcoming renewal

## Scene 5 — Compare

8–12 policies screened.

3 meaningful alternatives shown.

## Scene 6 — Decide

CoverageOS returns:

- RENEW
- MODIFY / MIGRATE
- PORT

with evidence and reasons.

## Scene 7 — Approve

User explicitly approves one action.

## Scene 8 — Contract condition test

Final contract is checked against approved terms.

If unchanged:
- proceed

If changed:
- stop payment
- show exact changed term
- ask for fresh approval

## Scene 9 — Pine

Sandbox payment executes.

## Scene 10 — Memory

New policy snapshot and next renewal state are stored.

End.

---

# 29. Demo "wow moment"

The best wow moment is NOT a chatbot response.

It is this:

> The user approves a cheaper policy.

CoverageOS checks the final contract and discovers:

> A 20% co-pay now applies to one parent.

CoverageOS automatically stops the payment.

UI:

```text
PAYMENT PAUSED

You approved:
No co-pay

Final policy:
20% co-pay for MEMBER_02

This materially changes the decision.

Fresh approval required.
```

This demonstrates:

- policy understanding
- memory
- autonomy
- safety
- Pine integration
- contract-conditioned mandates
- policyholder representation

---

# 30. Success criteria for V1

The V1 is successful if it can reliably:

1. accept a policy document
2. mask PII
3. detect product / UIN
4. reconstruct the policy
5. extract canonical fields with provenance
6. calculate continuity state
7. compare against curated alternatives
8. produce Renew / Modify / Port
9. explain recommendation with evidence
10. capture explicit approval
11. re-check final terms
12. complete / simulate Pine sandbox payment
13. update Insurance Memory

Do not judge V1 success by:
- number of insurers
- frontend polish
- chat UI complexity
- number of agents
- amount of LLM orchestration

Correctness and a complete vertical slice matter more.

---

# 31. What the coding agent should build first

Recommended order:

## Phase 1
- canonical policy schema
- sample current policy
- sample alternative corpus
- local policy JSON model

## Phase 2
- PDF/image ingestion
- UIN/product identification
- PII masking
- provenance model

## Phase 3
- policy extraction
- IRDAI/official wording retrieval
- Insurance Memory

## Phase 4
- deterministic continuity engine
- hard constraints
- comparison layer

## Phase 5
- recommendation engine
- Renew / Modify / Port output
- confidence + unknowns

## Phase 6
- approval snapshot
- final-contract diff engine

## Phase 7
- Pine sandbox

## Phase 8
- frontend polish
- optional Gnani interface

Do not start with:
- fancy UI
- multi-agent framework
- LangGraph complexity
- claims
- email
- scraping marketplaces

---

# 32. Open decisions still to resolve

The coding agent should not silently invent answers to these.

Flag them clearly when implementation reaches them.

## A. Exact curated insurers / policies
We still need to select the initial 8–12 products.

## B. Real sample policy
Ideally use one redacted real health policy.

## C. Live premium data
Need a practical quote acquisition strategy for the demo cohort.

## D. Exact comparison weights
Hard constraints vs preferences still need explicit configuration.

## E. Modify semantics
Need to decide exact subset supported in V1:
- sum insured change
- rider change
- deductible change
- migration within insurer

## F. Network hospital source
Need to decide if included in V1 comparison or deferred.

## G. Pine sandbox capabilities
Need to adapt to exact Ken-provided access once credentials arrive.

## H. Round 2 evaluation requirements
Ken has not yet provided final Round 2 judging details.
Do not over-optimize the product until these arrive.

---

# 33. Important product principles

1. **Policyholder first**
2. **Evidence over assertion**
3. **History matters**
4. **Do not optimize only for cheapest premium**
5. **Continuity is a first-class object**
6. **AI explains; deterministic rules enforce**
7. **Human approval at consequential boundaries**
8. **Privacy before reasoning**
9. **No hidden policy scoring**
10. **Do not pretend unavailable integrations exist**
11. **Build one strong vertical slice**
12. **Never turn CoverageOS into another marketplace**

---

# 34. One-sentence product definition

> **CoverageOS is a privacy-preserving health-insurance agent that remembers a household's policy history, protects continuity, recommends Renew, Modify/Migrate, or Port, and executes only when the final contract still matches what the customer approved.**

---

# 35. Current final V1 flow

```text
UPLOAD POLICY
      ↓
MASK IDENTITY
      ↓
DETECT PRODUCT / UIN
      ↓
FETCH OFFICIAL WORDING
      ↓
BUILD INSURANCE MEMORY
      ↓
AUDIT CURRENT COVER
      ↓
SCREEN ALTERNATIVES
      ↓
CHECK CONTINUITY
      ↓
RENEW / MODIFY / PORT
      ↓
USER APPROVAL
      ↓
FINAL CONTRACT RE-CHECK
      ↓
MATCH?
 /       \
YES       NO
 ↓         ↓
PINE      PAUSE
 ↓         ↓
PAY    RE-APPROVE
 ↓
UPDATE MEMORY
```

This is the build target.
