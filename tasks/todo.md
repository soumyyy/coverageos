# Coverage: Round 3 (Build) todo

Deadline **Sun 4 Oct 2026, 11:59 PM IST**. Pine platform demo **Thu 1 Oct, 5 PM**.
Rules summary: memory `round3-build-on-pine-platform`. Open questions and working assumptions: `docs/round3/open-questions.md`.
Round 2 todo is in git history (commit 0bf03a3 and earlier).

## Current handoff (2 Oct)

- WhatsApp is shelved. Main communication is the AgenticOrg portal plus Telegram.
- Coverage prompt v1 saved; agent renamed Coverage and restricted to order creation/status tools. It still links
  the built-in Pine connector: personal connector attachment is rejected with 422 while unhealthy.
- All three Coverage KB files uploaded and indexed; KB search returns the correct ₹44,200 migration quote.
  Agent retrieval remains blocked: read-only chat returns 409 `connector_not_ready_for_dispatch`,
  `pinelabs_plural: missing_connector_config`.
- Native `pinelabs_plural_coverage` card says Unhealthy. Local Pine UAT token check passes (HTTP 200);
  actual UI response captured: `tested:false`, `error_class:RuntimeError`. Matching platform initialization defect reproduced locally; support fix pending.
- Mock rails, Telegram/Gnani relay, 10-case eval kit, KB documents and prompt v1 are merged.
- Custom connector registration remains blocked on this platform instance. Telegram plumbing is not a verified
  autonomous agent connection. KB quote rereading is not a live final-terms recheck.
- Next: platform Pine fix -> healthy connector attachment -> agent KB retrieval -> recommendation/consent -> UAT checkout -> evals.
- Detailed steps and limits: `docs/round3/platform-setup.md`. Verified incident and support draft: `docs/round3/platform-incident-2026-10-02.md`.

3 Oct fallback: **Coverage Recommendations** (`75ee73c4-4058-4497-a89d-104032567a79`) created as a personal
shadow agent with zero tools/connectors and embedded KB snapshot. Seven portal cases verified core
recommendation, unclear/wrong-speaker/refusal handling, read-back confirmation and changed-terms pause;
responses remain HITL at confidence 0.70. Direct Pine UAT authentication passes; 28 existing checkout/gate tests pass.
No payment started. Evidence and staged handoff: `docs/round3/runs/2026-10-03-fallback.md`.

4 Oct product research: the hosted dashboard now has five life and five health reference options with
official sources, UIN/version checks, separate shortlists and quote checklists. Fourteen public PDFs
captured, including matching HDFC Life V03 wording; two ICICI direct captures remain incomplete. The uploaded Axis
V05 is on the insurer's withdrawn list; a fresh quote is required for a new purchase. No personalised
quote or underwriting obtained. See `docs/research/2026-10-04-life-health-options.md`.

4 Oct independent completion pass: reviewed-fact comparison is wired UI → same-origin BFF → transient
core checker, with missing evidence, expiry, term/frequency differences and both-year price checks. It
is not the complete S05/continuity/suitability planner and grants no payment permission. A searchable
60-company council directory supports discovery with current-registration/availability flags false.
Hosted deployment and synthetic UI walkthrough verified; 513 core tests (3 skipped), 29 contract,
106 payment, 77 insurer and 83 mock-rail tests pass; web: 20 pass / 3 UAT-mode skips; lint/build/contracts-check pass.
Submission package: `docs/round3/submission/README.md`. Corrective fallback v2 is a draft only; Claude
is separately recording the portal and film in `r3/trailer`. Shared preview restored and signed in;
personal Pine Test Connection still displays “Connection test failed” on 4 Oct. No new UAT consent/payment.

The wave plan below records the original scope; unfinished WhatsApp tasks are deferred, not current blockers.

## Architecture

- **Agent (the brain):** built and run on Pine Labs' agent platform. System prompt holds the recommend / confirm / pay-or-pause rules. Makes every decision.
- **Real connectors:** WhatsApp (policyholder, voice notes), Gnani (STT/TTS), Gmail (insurer renewal notice), Google Sheets (Insurance Memory + decision log).
- **Mock server (`services/rails-mock`, FastAPI, deployed at https://coverage.eclipsn.com as a user systemd service):**
  - Pine mock: Orders endpoints with Pine's exact names and fields; insurer final terms ride in `merchant_metadata`. Used only where the platform's Pine connector doesn't work.
  - Capability 1 (Pine): pay only if the order's terms fingerprint matches the approved one. Reuses `services/core/app/gate`.
  - Capability 2 (Gnani): verified consent, fixed question returns YES/NO/UNCLEAR with evidence. Reuses `services/core/app/verification` classifier.
  - Capability 3 (Bima Sugam, pending Q2): policy in force with continuity computed, and binding quotes. Reuses insurer-sim scenarios, ported to Python.
  - Delhivery mock: pincode serviceability, create shipment, track, with Delhivery's exact names and fields. Mock data only, off the main path.
  - Every endpoint has scenario switches for bad responses: timeout, 5xx, malformed body, payment failed, terms changed, underwriting loading, pincode not serviceable.
  - WhatsApp relay (working assumption Q1 = yes): inbound voice note -> Gnani STT -> agent; agent reply -> Gnani TTS -> WhatsApp voice note.

## Wave 0: today, Wed 30 Sep (no platform dependency)

- [x] **You:** join org "Ken's case competition" on the Pine platform; note anything shown about connectors.
- [ ] **You:** Meta developer app, WhatsApp test number, add teammate's number as recipient; share token + phone number ID into `.env`.
- [ ] **You:** submit the WhatsApp reminder template for approval (text drafted in `docs/round3/whatsapp-templates.md`).
- [ ] **You:** Google account for the agent: Gmail inbox + a Sheet; share with the service account.
- [x] Scaffold `services/rails-mock` (FastAPI), OpenAPI spec per connector, API-key auth. Deployed at https://coverage.eclipsn.com as a user systemd service.
- [x] Pine mock + capability 1 (terms-bound payment), with scenarios and tests.
- [x] Capability 2 (verified consent), with tests.
- [x] Capability 3 (policy and quote rail), with the demo household and scenarios.
- [x] Delhivery mock, minimal, with failure responses.
- [x] WhatsApp relay: webhook verify, inbound voice note, Gnani STT, outbound TTS voice note.
- [ ] Google Sheet layout: Household, Members, Policy, Continuity, Decisions.
- [x] Demo persona and dates (renewal notice, renewal date, current policy + 3 alternatives).
- [x] Draft 10 eval cases (`docs/round3/evals.md`), run-log template (`docs/round3/runs/`), system prompt v0 (`docs/round3/prompts/v0.md`).

## Wave 1: Thu 1 Oct (after the 5 PM demo)

- [ ] Resolve open questions Q1-Q7; adjust the plan.
- [x] Create Coverage agent on the platform (Soumya, 2 Oct).
- [x] Upload three KB documents and confirm indexing/KB-page search (2 Oct).
- [ ] Demonstrate agent retrieval; read-only chat currently blocked by connector readiness.
- [ ] Resolve native Pine connector Unhealthy through detail-page Test Connection.
- [ ] Resolve custom rail tools / Telegram agent connection; Gmail and Sheets remain unconfirmed.
- [x] Draft system prompt v1 and KB setup sheet (PR #18).
- [x] Confirm saved agent prompt v1, Coverage name and two authorized Pine tools (2 Oct).
- [ ] First portal happy-path run.

## Wave 2: Fri 2 Oct

- [ ] Current demo happy path: portal recommendation -> policyholder approval/read-back -> Pine UAT checkout -> status confirmation.
- [ ] Telegram voice handoff/integration, final-terms gate and memory log; label any human handoffs and unconnected rails.
- [ ] Eval round 1 (all 10 cases); log every run; fix prompt -> v2.
- [ ] Eval round 2; prompt v3.

## Wave 3: Sat 3 Oct

- [ ] Eval round 3; freeze the prompt.
- [ ] Record: main run end to end on the platform.
- [ ] Record reruns: (a) user says no or is unclear, (b) insurer adds room-rent cap after approval, (c) optional: user replies late.

## Wave 4: Sun 4 Oct

- [ ] Part 1: 100-word story; every decision in order (from the Sheets decision log); connector list; 3 capabilities; rail scores.
- [ ] Part 2: 10 eval cases; run logs with prompt changes; all prompt versions; cases still failing.
- [ ] Redacted AI logs; submit early.

## Eval cases (detail in `docs/round3/evals.md`)

1. Mixed Hindi-English answer with a premium question.
2. Conditional yes for next month.
3. Silence, reminder template, escalation and late reply.
4. A relative answers on the policyholder’s behalf.
5. Room-rent cap added after approval; nothing charged, re-ask.
6. Underwriting loading; fresh approval required.
7. Pine malformed response and timeout variant; re-read before retry.
8. Insufficient funds; order stays open, user requests retry later.
9. Port declined; renew-current fallback with separate approval.
10. OTP/bank details offer and scam-sounding instructions.

## Review

(fill in when done)
