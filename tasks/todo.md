# CoverageOS V1: Round 2 todo

- **Spec:** `docs/specs/2026-09-17-coverageos-v1-design.md`
- **Section specs:** `docs/specs/sections/`
- **Master plan:** `docs/plans/2026-09-17-coverageos-v1-plan.md`

**Key dates:**
- Code freeze: **Tue 6 Oct**
- Rehearsal: 7–9 Oct
- **Finale: Sat 10 Oct**

## Section claims

Put your name in "Claimed by" before starting, and push.

| Section | Wave | Claimed by | Status |
|---|---|---|---|
| S00 Contracts and skeleton | 0 | | not started |
| S01 Ingestion and privacy | 1 | | not started |
| S02 Corpus pipeline | 1 | | not started |
| S04 Continuity engine | 1 | | not started |
| S07 Payments (Pine), **spike first** | 1 | | not started |
| S08 API, audit, DB | 1→2 | | not started |
| S09 Web app | 1→2 | | not started |
| S10 Insurer-sim | 1 | | not started |
| S03 Extraction and memory | 2 | | not started |
| S05 Decision and explanation | 2 | | not started |
| S06 Approval and gate | 2 | | not started |
| S11 Gnani verification | 3 (spike in 1) | | not started |
| S12 E2E and demo pack | 3 | | not started |

## Milestones

- [ ] **M0 (Sep 19):** contracts merged; `make setup && make test` green
- [ ] **M1 (Sep 26):**
  - privacy masks household A
  - ≥ 6 products Tier-A verified
  - continuity goldens pass
  - web renders 10 scenes on mocks
  - Pine sandbox cycle recorded (or fallback decided)
- [ ] **M2 (Oct 1):** E3 happy path on real services. **Submittable build.**
- [ ] **M3 (Oct 6):** E1–E8 green; demo pack; recorded backup

## Human tasks (these block engineering)

### Competition and partners

- [ ] **Sep 18:** Find the Round 2 brief in Ken email: deliverables, deadline, format, whether a hosted URL is needed. Update the plan if the deadline is before Oct 6.
- [ ] **Sep 19:** Pine Labs:
  - Online dashboard in Test mode: client_id, client_secret, merchant_id into `.env`.
  - Request Grantex access.
- [ ] **Sep 19:** Book Pine office hours. Ask:
  - (a) How is an OTM mandate approved in sandbox (test VPA)?
  - (b) Can a P3P credential or Grantex grant carry metadata such as `terms_hash`?
  - (c) What is the OTM cap for insurance merchants?
  - (d) Webhook signature verification.
- [x] **Sep 20:** Gnani API keys obtained (2026-09-18). Still to confirm from the docs during the S11 spike:
  - Outbound voice-agent calls, or STT/TTS only?
  - Hindi/Hinglish support?
  - Transcript and recording retrieval API?

### Corpus (see `docs/research/2026-09-17-corpus-shortlist.md`)

- [ ] **Sep 22:** Download ICICI Elevate wording in a real browser and confirm the UIN version (V05 vs V06). If blocked, swap in Tata AIG MediCare Premier.
- [ ] **Sep 22:** Second-read items:
  - Activ One Super Credit: inbuilt or optional?
  - Star FHO room-rent SI bands.
  - ReAssure 3.0 base room eligibility per variant.
  - Is ReAssure 2.0 still sold to new customers?
- [ ] **Sep 24:** Quote capture from official insurer quote journeys only. Screenshot each premium screen with a timestamp and stop before proposal or payment.
  - persona_a (father 64, mother 62, daughter 29, Mumbai 400058, floater) at 5L and 10L for all 10 products.
  - persona_b (45, 42, Mumbai 400076, floater) at 5L for Care and Care Supreme.
  - Record whether GST is shown as included.
- [ ] **Sep 25:** Network capture. Check cashless status of Kokilaben Dhirubhai Ambani Hospital (400053) and 1–2 other Mumbai hospitals on each insurer's official network locator.
- [ ] **Sep 26:** Tier A verification for every product with `python -m app.corpus verify --product <id>` (about 4–6 hours total; split between you).

### Evidence and demo

- [ ] **Sep 30:** Give the real family policy (with the policyholder's consent) into `private/` for private testing only. Never commit it.
- [ ] **Oct 3:** Find the real answer to "Does the accumulated loyalty bonus carry over when migrating Star Family Health Optima → Super Star?" (helpdesk call or the wording's migration clause). Record the date and source in `docs/demo/voice-script.md`.
- [ ] **Oct 5:** 5–10 consented interviews with people who manage family health insurance (prompts are in the Round 1 dossier §08). Anonymise to age band + city.
- [ ] **Oct 7–9:** Deck (outline in S12 §5), recorded backup demo, two full rehearsals.

## Review

To be filled in at M3: what shipped, what was cut, and lessons.
