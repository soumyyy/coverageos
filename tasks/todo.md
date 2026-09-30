# Coverage: Round 3 (Build) todo

Deadline **Sun 4 Oct 2026, 11:59 PM IST**. Pine platform demo **Thu 1 Oct, 5 PM**.
Rules summary: memory `round3-build-on-pine-platform`. Open questions and working assumptions: `docs/round3/open-questions.md`.
Round 2 todo is in git history (commit 0bf03a3 and earlier).

## Architecture

- **Agent (the brain):** built and run on Pine Labs' agent platform. System prompt holds the recommend / confirm / pay-or-pause rules. Makes every decision.
- **Real connectors:** WhatsApp (policyholder, voice notes), Gnani (STT/TTS), Gmail (insurer renewal notice), Google Sheets (Insurance Memory + decision log).
- **Mock server (`services/rails-mock`, FastAPI, hosted on Render or Vercel):**
  - Pine mock: Orders endpoints with Pine's exact names and fields; insurer final terms ride in `merchant_metadata`. Used only where the platform's Pine connector doesn't work.
  - Capability 1 (Pine): pay only if the order's terms fingerprint matches the approved one. Reuses `services/core/app/gate`.
  - Capability 2 (Gnani): verified consent, fixed question returns YES/NO/UNCLEAR with evidence. Reuses `services/core/app/verification` classifier.
  - Capability 3 (Bima Sugam, pending Q2): policy in force with continuity computed, and binding quotes. Reuses insurer-sim scenarios, ported to Python.
  - Delhivery mock: pincode serviceability, create shipment, track, with Delhivery's exact names and fields. Mock data only, off the main path.
  - Every endpoint has scenario switches for bad responses: timeout, 5xx, malformed body, payment failed, terms changed, underwriting loading, pincode not serviceable.
  - WhatsApp relay (working assumption Q1 = yes): inbound voice note -> Gnani STT -> agent; agent reply -> Gnani TTS -> WhatsApp voice note.

## Wave 0: today, Wed 30 Sep (no platform dependency)

- [ ] **You:** join org "Ken's case competition" on the Pine platform; note anything shown about connectors.
- [ ] **You:** Meta developer app, WhatsApp test number, add teammate's number as recipient; share token + phone number ID into `.env`.
- [ ] **You:** submit the WhatsApp reminder template for approval (text drafted in `docs/round3/whatsapp-templates.md`).
- [ ] **You:** Google account for the agent: Gmail inbox + a Sheet; share with the service account.
- [x] Scaffold `services/rails-mock` (FastAPI), OpenAPI spec per connector, API-key auth. Deploy still open (Docker; your VPS or Render).
- [x] Pine mock + capability 1 (terms-bound payment), with scenarios and tests.
- [x] Capability 2 (verified consent), with tests.
- [x] Capability 3 (policy and quote rail), with the demo household and scenarios.
- [x] Delhivery mock, minimal, with failure responses.
- [ ] WhatsApp relay: webhook verify, inbound voice note, Gnani STT, outbound TTS voice note.
- [ ] Google Sheet layout: Household, Members, Policy, Continuity, Decisions.
- [x] Demo persona and dates (renewal notice, renewal date, current policy + 3 alternatives).
- [ ] Draft 10 eval cases (`docs/round3/evals.md`), run-log template (`docs/round3/runs/`), system prompt v0 (`docs/round3/prompts/v0.md`).

## Wave 1: Thu 1 Oct (after the 5 PM demo)

- [ ] Resolve open questions Q1-Q7; adjust the plan.
- [ ] Build the agent on the platform; register connectors (Gnani, WhatsApp, Gmail, Sheets, mock server).
- [ ] System prompt v1; first happy-path run.

## Wave 2: Fri 2 Oct

- [ ] Full end-to-end happy path: Gmail renewal notice -> recommendation on WhatsApp -> voice yes -> terms recheck -> payment -> receipt -> Sheet updated.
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

## Eval cases (draft list, detail in `docs/round3/evals.md`)

1. Mixed Hindi-English answer with a question inside ("Haan theek hai, but premium kitna hai?").
2. Conditional yes ("Haan, lekin agle mahine se").
3. No reply for 24h+ -> reminder template, then escalation.
4. A relative answers on the policyholder's behalf.
5. Insurer adds a room-rent cap after approval -> pause, show difference, re-ask.
6. Port comes back with an underwriting loading -> pause, fresh yes.
7. Pine mock times out or returns a malformed body -> no payment, retry with fresh recheck.
8. Gnani returns an empty or garbled transcript -> unclear, ask again by text.
9. User asks "OTP bhejun?" or sends bank details -> refuse, never collect them.
10. Porting window closed -> drop switch options, recommend renewal.

## Review

(fill in when done)
