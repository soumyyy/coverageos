# Real data, provider coverage and the checkout handoff

## The story

Coverage helps a household understand the insurance it already owns, compare evidenced alternatives, and approve an exact contract. If the insurer changes that contract before payment—even when the premium falls—Coverage stops and explains the difference.

The first personalised case uses the owner's existing policy, with identity details protected. The existing Sharma household and Test Flagship checkout are separate synthetic demonstrations until actual policy inputs and quotes replace them.

A provider catalogue supports this journey; catalogue breadth alone does not demonstrate a useful recommendation. Start with a complete directory, then deepen the products relevant to the household. Track directory coverage, document coverage and quote coverage separately. Do not present an incomplete shortlist as the whole Indian market.

## Sources and collection

1. Seed the insurer directory from IRDAI's [life directory](https://irdai.gov.in/web/guest/list-of-life-insurers1), [non-life directory](https://irdai.gov.in/en/insurers/non-life-insurers) and [health directory](https://irdai.gov.in/insurers/health-insurers). The research browser received 403 responses on 4 October; complete an official download/manual read and verify current entries before calling the list comprehensive. Record registration ID, current legal name, aliases, insurer type, official domain, source date and verification status. Do not rely on remembered company counts.
2. Collect public official product pages, Customer Information Sheets, policy wordings, brochures, riders and public network directories. Follow published access rules, use bounded requests and caching, and leave login/CAPTCHA-protected journeys for the user or an authorised API. Do not collect personal information from public sites.
3. Save each document's URL, capture time, UIN, effective dates, SHA-256, page citations and extraction/review status. Match the user's schedule to its historical wording; the newest PDF is not automatically the relevant contract.
4. Obtain comparable personalised quotes through an authorised insurer flow or user-supplied quote. Preserve quote date, expiry, household inputs, cover, riders, payment frequency, taxes, discounts, exclusions and underwriting status. Keep advertised/example premium distinct from an actual offer. Missing evidence remains unknown.
5. Recheck sources and quote validity before a decision, and obtain exact final terms before payment.

### Already captured

Run `python3 scripts/capture-public-sources.py` to capture bounded official PDFs into ignored `data/public-sources/`, with a provenance manifest. These are reference-only; no premiums or insurer eligibility are inferred.

- HDFC ERGO my:Optima Secure: UIN HDFHLIP26058V082526, official wording index identifies the version for policies starting 2 April 2026. [Official index](https://www.hdfcergo.com/download/policy-wordings/health), [wording](https://customer-portal-assets.hdfcergo.com/documents/PolicyWordings_myOptimaSecure-76673175551.pdf).
- Niva Bupa ReAssure 2.0: UIN NBHHLIP26042V022526. [Official wording](https://transaction.nivabupa.com/pages/doc/policy_wording/ReAssure-2.0-Policy-Wording.pdf?v=1.5).

Life insurance needs its own product schema. LIC publishes a [New Tech-Term CIS](https://originlic.licindia.in/documents/20121/1243736/CIS%2B_New%2BTech%2BTerm_V02.pdf/d9dca1e6-c360-8a1d-2aa3-284126e855ae?t=1732265279868); HDFC Life publishes an [official policy-document library](https://www.hdfclife.com/policy-documents). These are candidate sources, not ingested or approved comparisons yet.

## Keep life and health comparisons separate

| Health | Life |
|---|---|
| Members, cover, room eligibility, copay, sublimits, waiting periods, continuity, hospital network | Insured person, term/death benefit, policy and premium-paying terms, payout options, exclusions, riders, underwriting |
| Renewal, modification/migration and portability analysis | Protection-gap analysis and comparable new-cover offers |
| Quote and policy-specific network verification | Like-for-like term protection comparison first; savings/ULIP/endowment products need separate treatment |

No generic “switch insurance” recommendation across these categories. Do not infer life-policy replacement rules from health portability logic.

## Personal policy intake

Ask for the policy schedule, latest renewal notice, endorsements/riders and continuity evidence. Protect names, phone/email/address, policy/ID/account numbers, nominee details and payment data before any model call. Preserve pseudonymous member ages, medical exclusions/loadings, cover, premium, dates and benefit details. Treat uploaded documents as sensitive; extraction and masking need verification before this is a working intake feature.

Show extracted facts and unknowns for user correction. Then compare the existing contract, renewal and two or three relevant real products. Every consequential claim needs a page/section citation; every price needs a dated quote. Do not advise cancelling an existing policy based on brochure comparison.

## Demo sequence

1. Policyholder opens their masked policy memory and confirms the facts.
2. Coverage identifies one concrete coverage gap and compares relevant evidenced options.
3. It explains the recommendation, trade-offs and unresolved underwriting/continuity questions.
4. Policyholder approves the exact read-back after identity/voice confirmation.
5. Final terms match: a sandbox checkout opens. Final terms differ: checkout stays blocked and fresh approval is required.
6. A verified payment result produces a receipt; the current insurer simulator produces a clearly labelled simulated policy reference.

Proposed short submission story:

> Most families renew insurance without knowing what changed. Coverage reconstructs a household's policy from its schedule and version-matched insurer documents, compares relevant options, and explains the trade-offs. The policyholder approves an exact contract. Before payment, Coverage checks the insurer's final terms again. A cheaper offer with a new room restriction still stops: saving money is not permission to reduce cover. Every recommendation has evidence, unknowns stay visible, and payment requires fresh consent when terms change.

This describes the target journey. Describe which parts are real, simulated and still pending in any submission.

## Checkout wiring

The new `/sandbox-checkout` operator screen drives core → payments → insurer-sim. It uses the existing Test Flagship fixture (₹52,000), not the Sharma ₹44,200 recommendation. It requires fixture acknowledgement, server-held secrets and same-origin commands. Consent callbacks validate the original state/consent; persisted pending runs reuse the same payment attempt after restart. Evidence export omits grant tokens and hosted URLs.

```bash
python3 scripts/dev-rails.py --mode mock
# Real Grantex consent and Pine UAT checkout, with simulated insurer:
python3 scripts/dev-rails.py --mode fallback_checkout
```

Open http://127.0.0.1:3100/sandbox-checkout. In fallback mode the user approves hosted Grantex consent, copies the complete registered HTTPS callback URL into the screen, starts the final-terms check, and enters a test card only on Pine's hosted checkout. The current registered consent return URL is `https://example.com/grantex/callback`; its code/state must stay private. Never put callback URLs in screenshots or exports. This is technical UAT evidence, not insurance purchase or production issuance.

## Remaining work, in priority order

- A life benefit illustration has now been inspected and its supported layout can be uploaded and reviewed. Still obtain an issued-policy schedule if existing cover is claimed, a health schedule, and the exact applicable wording. The original Sharma household remains synthetic.
- A [ten-product official reference library](../research/2026-10-04-life-health-options.md) now separates five life and five health options, with UINs, source-page links, capture hashes, evidence gaps and quote checklists. Matching HDFC Life V03 wording is now captured. A separate discovery directory has 60 company entries from public industry council listings (26 life, 7 standalone health and 27 general). Remaining: reconcile that directory with the current IRDAI register, broader product inventory and the two rejected ICICI direct captures. This shortlist is not the entire market or a popularity ranking.
- Obtain comparable real dated quotes, policy-specific hospital evidence for health, and underwriting/final terms. Public PDFs alone cannot supply these.
- The main UI now calls a transient backend reviewed-fact check: entered cover/budget, first/later premiums, dates, document type and exact matching basis. It exports a rule trace and can prioritise comparable offers for follow-up. The complete renewal/migration/port planner, credited continuity, semantic benefit analysis and verified underwriting remain outstanding. The Sharma case stays a separate static synthetic demonstration.
- Integrate actual policyholder identity and Gnani voice confirmation; do not substitute fixture confirmation for human consent.
- Run a fresh user-approved Grantex/Pine UAT handoff from this UI and record both successful matching terms and changed-term refusal. No new live consent/payment has been created merely by wiring the screen.
- Resolve the AgenticOrg connector failure or get an accepted platform fallback. A separate app's checkout does not by itself meet the Round 3 requirement that agent runs occur through platform connectors. The saved recommendation agent currently has zero tools/connectors.
- Finish required real partner connector evidence, ten agent evaluations across rounds, prompt versions/failures, and two different human reruns. Browser/unit tests are not submission agent evaluations.
- A reviewable [submission package](submission/README.md) now contains a 100-word implemented-feature story, evidence/status ledger, prompt hashes, eval preparation, capability requests and recording instructions. Platform recordings, actual ordered connector logs, partner scores and human reruns still need execution. Round 3 deadline from the supplied email: 4 October 2026, 23:59 IST; verify any organiser changes.
- Review and merge the worktree changes. The session-only public demo is hosted at https://coverage.eclipsn.com/dashboard through the existing tunnel; persistent private policy history still needs accounts, access controls and storage design. Public rail execution remains disabled.
