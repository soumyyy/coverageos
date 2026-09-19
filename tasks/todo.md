# CoverageOS V1: Round 2 todo

- **Spec:** `docs/specs/2026-09-17-coverageos-v1-design.md`
- **Section specs:** `docs/specs/sections/`
- **Master plan:** `docs/plans/2026-09-17-coverageos-v1-plan.md`
- **Revision R1 (2026-09-19):** Pine is the main rail and is built first (rail slice: S07 + S10 + S06). Gnani is a thin household voice layer (S11). The corpus is 1 current policy + 3 alternatives. Household A is the only demo path. Claim Mode is deck-only; Delhivery is out.

**Key dates:**
- Code freeze: **Tue 6 Oct**
- Rehearsal: 7–9 Oct
- **Finale: Sat 10 Oct**

## Section claims

Put your name in "Claimed by" before starting, and push.

| Section | Wave | Claimed by | Status |
|---|---|---|---|
| S00 Contracts and skeleton | 0 | Claude session | S00.1–S00.7 + R1 contracts done; S00.8 fixtures next |
| S07.1 Pine sandbox spike | 0 | Claude session | done for what keys allow: token, mandate create and local 402 proof work; mandate approval and Grantex unproven |
| S11.1 Gnani access spike | 0 | Claude session | done: option B chosen (branch worktree-agent-a5870e084ea54d528, aa0fd55); merge before S11 |
| S07 Payments (Pine), **rail slice** | 1 | | not started |
| S10 Insurer-sim, **rail slice** | 1 | | not started |
| S06 Approval and gate, **rail slice** | 1 | | not started |
| S01 Ingestion and privacy | 1 | | not started |
| S02 Corpus pipeline (4 core products) | 1 | | not started |
| S04 Continuity engine | 1 | | not started |
| S08 API, audit, DB | 1→2 | | not started |
| S09 Web app | 1→2 | | not started |
| S03 Extraction and memory | 2 | | not started |
| S05 Decision and explanation | 2 | | not started |
| S11 Gnani household voice | 2 (spike in 0) | | not started |
| S12 E2E and demo pack | 3 | | not started |

## Milestones

- [ ] **M0 (Sep 20):** contracts merged; `make setup && make test` green; Pine and Gnani spikes started
- [ ] **M1 (Sep 25):**
  - rail slice: `python -m app.gate demo` pays the fixture (`match`) and pauses it (`room_rent_modified`)
  - Pine sandbox cycle recorded, or the fallback decided by Sep 24
  - Gnani option A (outbound call) or B (browser session) chosen, with a Hindi sample
  - privacy masks household A
  - continuity goldens pass
  - web renders 10 scenes on mocks
- [ ] **M2 (Oct 1):** E3 happy path, including the voice confirmation, on real services; 4 core products Tier-A verified and quoted. **Submittable build.**
- [ ] **M3 (Oct 6):** E1–E8 green; demo pack; recorded backup

## Human tasks (these block engineering)

### Competition and partners

- [ ] **Sep 18:** Find the Round 2 brief in Ken email: deliverables, deadline, format, whether a hosted URL is needed. Update the plan if the deadline is before Oct 6.
- [ ] **Sep 19 (most urgent):** Pine Labs:
  - [x] Test-mode client_id, client_secret and merchant_id are in `.env` and work.
  - [ ] Request Grantex access (`GRANTEX_API_KEY` is still empty).
  - [ ] Approve one OTM mandate in UAT by hand. The spike README has the steps. This decides OTM vs the fallback by Sep 24.
  - [ ] Ask Pine to enable card pre-auth on the test merchant (the fallback needs it).
- [ ] **Sep 20 (optional now):** the S11.1 spike chose option B (browser voice session), so no phone number is needed unless Gnani grants a Platform key for outbound calls. Ask Gnani office hours (9 questions in the spike README). A teammate still plays the father on a microphone.
- [ ] **Sep 20:** Add a Gemini or OpenAI key to `.env` (still empty). Everything has a fallback, but extraction is much faster with one.
- [ ] **Sep 19:** Book Pine office hours. Ask:
  - (a) How is an OTM mandate approved in sandbox (test VPA)?
  - (b) Can a P3P credential or Grantex grant carry metadata such as `terms_hash`?
  - (c) What is the OTM cap for insurance merchants?
  - (d) Webhook signature verification.
- [x] **Sep 20:** Gnani API keys obtained (2026-09-18). Still to confirm from the docs during the S11.1 spike:
  - Outbound voice-agent calls (option A), or STT/TTS only (option B)?
  - Hindi/Hinglish support?
  - Transcript and recording retrieval API?

### Corpus (see `docs/research/2026-09-17-corpus-shortlist.md`)

Core set only (R1): Star Family Health Optima (current), Star Super Star, HDFC ERGO my:Optima Secure, Care Supreme.

- [ ] **Sep 22:** Second read: Star FHO room-rent SI bands.
- [ ] **Sep 24:** Quote capture from official insurer quote journeys only. Screenshot each premium screen with a timestamp and stop before proposal or payment.
  - persona_a (father 64, mother 62, daughter 29, Mumbai 400058, floater) at 5L and 10L for the 4 core products (8 screenshots).
  - Record whether GST is shown as included.
- [ ] **Sep 25:** Network capture. Check cashless status of Kokilaben Dhirubhai Ambani Hospital (400053) and 1–2 other Mumbai hospitals on the Star, HDFC ERGO and Care network locators.
- [ ] **Sep 26:** Tier A verification for the 4 core products with `python -m app.corpus verify --product <id>` (about 2 hours).
- [ ] **After M3 only:** expansion products (ReAssure 3.0 first), the ICICI Elevate browser download, and the remaining second-read items.

### Evidence and demo

- [ ] **Sep 30:** Give the real family policy (with the policyholder's consent) into `private/` for private testing only. Never commit it.
- [ ] **Oct 3:** Write the Hindi voice script in `docs/demo/voice-script.md`, have a native speaker check it, and rehearse the call live with the teammate who plays the father.
- [ ] **Oct 3 (optional):** Find the real answer to "Does the accumulated loyalty bonus carry over when migrating Star Family Health Optima → Super Star?" (helpdesk call or the wording's migration clause). It goes in the deck; in the product it stays an acknowledged unknown.
- [ ] **Oct 5:** 5–10 consented interviews with people who manage family health insurance (prompts are in the Round 1 dossier §08). Anonymise to age band + city.
- [ ] **Oct 7–9:** Deck (outline in S12 §5), recorded backup demo, two full rehearsals.

## Review

To be filled in at M3: what shipped, what was cut, and lessons.
