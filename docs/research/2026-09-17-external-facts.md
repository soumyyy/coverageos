# External facts verified 2026-09-17

Source of truth for specs. Every item was found in a cited source. UNCERTAIN items are marked.

## 1. The Ken — Great Rewiring Case-Build Competition 2026

Sources: https://the-ken.com/case-competition-2026/ · https://the-ken.com/case-competition-2026/terms-and-conditions/

- Timeline: Round 1 closed 10 Sep. Shortlist and rails round opened 15 Sep, with sandboxes, docs and office hours from Pine Labs, Delhivery and Gnani. **Finale is 10 Oct**: a live presentation to investors and the rail partners. The terms put the whole competition at 14 Aug to 5 Nov.
- Two tracks:
  - **Product Strategy**: a fully specified build (flows, segment map, "the wall you hit and why").
  - **Product Build**: a working prototype on a partner sandbox.
  - A team can change track until the build-stage deadline.
- Judging (all submissions): Evidence, Creativity, Clarity, Feasibility, Thoroughness. Also weighed: "quality of your evidence, the depth of your load-bearing rail, the specificity of your ask".
- Rails: you don't have to use every one. The terms ask for "the single rail on which the solution depends". If a rail plays no part, say so and give the reason.
- Rules:
  - Teams must not touch live systems or real customer data.
  - Invented research or evidence means disqualification.
  - Interviewees must give consent.
- NOT PUBLIC: Round 2 deliverables, deadline and prize split. These probably arrive by email.

## 2. Pine Labs

- **P3P = Pine Labs Payments Protocol** (launched June 2026).
  - An HTTP 402 challenge leads to a one-time payment token, then a `P3P-Credential` header on the retry, then capture, then a signed `Payment-Receipt`.
  - The token is bound to amount, resource and expiry. **It is not bound to contract terms.**
  - https://www.pinelabs.com/docs/online-payments/ai/p3p
- **Grantex** (grantex.dev) is the consent and spend-limit layer: a hosted consent page, a grant token, scopes such as `mpp:payment:max_txn_paise:<n>`, and a per-grant budget.
- **Rails:**
  - UPI ReservePay: reportedly capped at ₹10k over 90 days, **too low for premiums**.
  - **UPI One-Time Mandate (OTM)**: ₹1 lakh default cap, 60-day validity, and insurance is a listed use case. This is the rail to use.
  - Card pre-auth.
- **Sandbox:**
  - Pine Labs Online dashboard, Test mode, Settings, API Keys.
  - UAT base URL `https://pluraluat.v2.pinepg.in`.
  - OAuth client_credentials at `POST /api/auth/v1/token`. You also need a merchantId.
- **SDKs:**
  - npm `p3p-client-sdk` and `p3p-server-sdk` (v1.3.0).
  - PyPI `pinelabs-online-p3p-server-sdk` (server only; **no Python client SDK found**).
- **MCP server:** `github.com/plural-pinelabs/pinelabs-online-mcp` (npm `pinelabs-mcp --env=uat`).
- UNCERTAIN:
  - No documented sandbox test VPA for approving mandates. Sandbox debits can fail with a generic "FAILED".
  - NPCI's Unified Agent Protocol launch status is unclear.

## 3. IRDAI rules for the continuity engine

Sources:
- [REG] IRDAI (Insurance Products) Regulations 2024, Sch III
- [MC-H] Master Circular on Health Insurance, 29-05-2024
- [MC-PPI] Master Circular on Protection of Policyholders' Interests, 05-09-2024
- No amendments to these rules found up to Sep 2026.

| Rule | Value | Ref |
|---|---|---|
| Portability window | request **30–60 days before renewal** (insurer may accept up to 15 days before) | MC-PPI 24.2 |
| Portability scope | whole policy, all members, at renewal only | MC-PPI 24.1–24.2 |
| Credits on port | SI, NCB, specific WP, PED WP, moratorium | MC-PPI 24.6 |
| Underwriting on port | allowed (Board-approved underwriting policy) | REG Sch III 10.2 |
| Timelines | old insurer 72h via IIB; new insurer decides within 5 days | MC-PPI 24.5 |
| Migration credits | same credits as porting; may underwrite if not continuously covered for 36 months | MC-H Ch I 11; REG 10.1 |
| Moratorium | **60 continuous months**; ported/migrated tenure counts; enhanced SI gets a fresh 60 months | REG Sch III 8 |
| PED waiting max | 36 months | REG Sch III 7 |
| Specific WP max | 36 months (accidents exempt) | REG Sch III 1.7 |
| Initial waiting period | **not regulatory any more**; product-defined, read from wording | MC-H Annex 6 |
| SI enhancement | waiting periods restart for the enhanced portion only | MC-PPI Sch D row 12 |
| Grace period | 30 days (15 for monthly); credits preserved | REG 1.3; MC-H 8(b) |
| Renewal denial | not allowed because of claims; only fraud, non-disclosure or withdrawal | REG 9.1–9.2 |
| Senior citizens | >10% annual premium hike for 60+ needs prior IRDAI consultation (circular 30-01-2025, secondary source) | UNCERTAIN primary |
| CIS | standardised "Know Your Policy – Health" sheet with Policy Clause Number per row | MC-PPI Schedule D |
| Product lists | insurers must publish products on offer and withdrawn; IRDAI HTML list may be stale after 2024; no CSV/API | MC-H Ch II |

## 4. DPDP

- Rules notified 14-11-2025.
- Main obligations apply from 13-05-2027: notice, security, 72h breach report to the Board, log retention of at least 1 year.
- IRDAI requires express consent for each instance of sharing medical records (MC-H Ch III II.3).
