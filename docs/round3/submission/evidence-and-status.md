# Evidence ledger

| Feature / requirement | Evidence | Status and limit |
|---|---|---|
| Guided dashboard and policyholder view | `apps/web/src/components/onboarding-app.tsx`, onboarding browser tests | Built; five steps; separate life/health session documents. Refresh clears the session. |
| Redacted PDF intake | `services/core/app/intake.py`, intake tests | Built for one narrow life-illustration layout. Unknown layouts stay manual. No OCR, general policy reconstruction or automatic identity redaction. Original private illustration was inspected locally and is not in this package. |
| Official product comparison | Research catalogue, capture manifest, page citations | Five life and five health references; 14 public PDFs captured, eight products with matching wording. Both ICICI direct captures remain incomplete. No popularity or complete-market claim. |
| Broader provider discovery | `provider-directory.json`, two public council listings with capture hashes | 60 source-listed companies: 26 life, seven standalone health, 27 general. Current IRDAI registration, complete coverage and retail availability are not verified. |
| Reviewed-fact comparison | `app/comparison.py`, unit tests and comparison browser tests | Budget/cover/date/basis check and rule trace. Follow-up preference only if complete offers share the entered basis and one is no dearer in both years. Text fingerprint equality is not legal equivalence, suitability, underwriting or continuity. |
| Full personalised renewal/migration/port planner | S02–S05 specification | Not complete. Needs actual policy facts, dated comparable quotes, continuity/network/underwriting evidence and further planner implementation. |
| Consent/final-terms payment gate | Core gate and payment tests; `/sandbox-checkout` operator UI | Technical UAT wiring exists. Local fallback uses real Grantex/Pine UAT and a simulated insurer. A new human-approved UAT run from this UI has not been recorded. Public dashboard payment routes are disabled. |
| Original Coverage agent and KB | 2 October platform incident | Agent created; three KB files uploaded/indexed; KB-page search worked. Agent retrieval/dispatch was blocked by its native connector. |
| Recommendation fallback | 3 October fallback observations | Saved shadow agent, no tools/connectors, embedded synthetic snapshot. Seven observations, confidence 0.70 and pending HITL. No HITL approvals, promotion or payment. |
| Connector repair | Dated platform response and local source reproduction | Personal connector returned `tested:false` / RuntimeError; original agent dispatch returned connector-not-ready. A fresh 4 October UI Test Connection again displayed “Connection test failed”; its HTTP body was not captured. Platform fix/healthy verification pending. Local token success does not repair the platform. |
| Ten complete agent evaluations over rounds | Eval definitions and fresh preparation JSON | Unrun. Local unit/browser tests and seven partial portal observations do not satisfy the end-to-end suite. |
| Two independent human reruns | Recording checklist | Not recorded. Agent cannot manufacture a participant's identity, voice or consent. |
| Logs, screenshots and recordings | Dated incident/fallback reports; own-app UI recording | UI proof and redacted summaries exist. Claude has separately recorded new fallback conversations on 4 October; the footage needs final review. Required integrated traces/voice/decision ledger/payment recording remain incomplete. Do not invent a Sheets log from summaries. |
| Public/private storage | Hosted session-only demo | No persistent private policy vault, accounts or access-control workflow in the MVP. Uploaded PDF bytes are transiently parsed; original document remains in the browser session. |

## Connector inventory

| Rail | Built / observed | Submission claim allowed |
|---|---|---|
| AgenticOrg native Pine | Configured, unhealthy in the last authenticated probe | Configuration and failure evidence only; fresh connector execution not verified. |
| Local Pine Plural UAT | Server-side payment adapter; direct authentication worked on 3 October | Separate technical sandbox. New checkout needs human test-card action and status read-back. |
| Grantex | Hosted consent/passkey integration in local fallback | Technical integration; each real approval belongs to the human. A rehearsed LLM yes is not a grant. |
| Insurer simulator / mock Bima Sugam rail | Synthetic quotes, terms and simulated issuance | Clearly simulated; no real insurer relationship or production issuance. |
| Gnani | Relay/classification integration and test coverage | Not a newly verified platform voice/identity run. Synthetic role/classifier tests cannot establish actual speaker identity. |
| WhatsApp / Telegram, Gmail, Sheets | Scaffolds / prior working assumptions; required connector path not freshly verified | No autonomous integrated run or real Sheet decision ledger claimed. WhatsApp was deferred; organiser acceptance of another channel is unconfirmed. |

## Three requested capabilities and provisional rail-score worksheet

These requests describe useful extensions. They are not claims that a partner currently provides them. Leave partner scores **not assessed** until actual connector runs provide evidence.

| Requested capability | Partner / proposed owner | Available implementation evidence | Remaining partner proof | Score |
|---|---|---|---|---|
| Pay only for the exact policyholder-approved amount and terms fingerprint; pause on any change | Pine Labs | Core signed gate, conditional-pay mock, payment adapter tests | Platform can carry/recheck the binding and return an attributable order/status trace | Not assessed |
| Return attributable YES / NO / UNCLEAR for a fixed read-back, preserving question/condition/refusal and speaker evidence | Gnani | Verification classifier and relay tests | Actual STT/TTS, identity assurance, evidence binding and platform connector run | Not assessed |
| Retrieve an issued policy and dated binding offer with version, credited continuity and underwriting evidence | Proposed policy/quote rail; organiser approval needed if Bima Sugam is outside eligible partners | Insurer simulator and schema | Real authorised policy/quote source and confirmation that this is an eligible capability | Not assessed |

If the third capability must belong to Pine/Gnani/Delhivery, propose a Pine status-and-retry capability: before retrying an unclear payment, read the same order; reconcile success/pending/failure, bind unchanged consent and prevent a duplicate debit. Existing payment tests cover this technical behaviour. Confirm eligibility before substituting it in the submission.

## Organiser clarification draft — not sent

“Our original AgenticOrg Coverage agent has indexed KB documents but its Pine connector health test returned RuntimeError before dispatch. We have preserved that response and a matching local source reproduction. The saved fallback agent has zero tools/connectors and only an embedded synthetic snapshot; a separate external app integrates Grantex and Pine UAT with a simulated insurer. May we submit those as explicitly separate evidence while the platform defect is unresolved? Please confirm whether the external operator handoff and dashboard are acceptable, which real connector runs remain mandatory, whether Telegram/portal may replace WhatsApp, and whether the third requested capability must belong to Pine, Gnani or Delhivery.”

No acceptance has been received. Forwarding this draft requires the owner's action or an explicit instruction to send it.
