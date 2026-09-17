# CoverageOS V1: Round 2 Design Spec

- **Status:** design approved 2026-09-17. This document is the source of truth for the build. Where it disagrees with `Handoff.md`, this document wins.
- **Inputs:**
  - `Handoff.md`
  - The Round 1 submission (`CoverageOS_TheKen_Assembly_Submission_Research.docx`)
  - `docs/research/2026-09-17-external-facts.md`
  - `docs/research/2026-09-17-corpus-shortlist.md`
- **Section spec sheets:** `docs/specs/sections/S00-*.md` … `S12-*.md`
- **Implementation plan:** `docs/plans/2026-09-17-coverageos-v1-plan.md`

---

## 1. Goal

By the **6 Oct 2026 code freeze**, have one working vertical slice that runs locally:

> Upload a health policy schedule → mask identity → reconstruct the policy from official wording → build Insurance Memory → prove what continuity survives, resets or stays uncertain → recommend RENEW / MODIFY-MIGRATE / PORT with evidence → capture approval → **re-check final terms before paying** → pay through Pine Labs P3P (sandbox) or pause → update memory. One Gnani voice call resolves an unresolved clause and stores the answer as evidence.

Timeline:
- **6 Oct:** code freeze.
- **7–9 Oct:** rehearsal, recorded backup, deck.
- **10 Oct:** live finale.

### 1.1 Success criteria (checked in S12)

1. The demo household's synthetic schedule PDF runs end to end without manual database edits.
2. Neither the LLM request log nor the reasoning DB contains any raw PII value from the fixture. A test enforces this.
3. Every fact shown in the UI opens to its evidence: document, page and excerpt, or a rule id and citation.
4. The continuity engine output for every golden case matches the expected output exactly.
5. The recommendation is reproducible: the same inputs produce the same action, reasons and confidence. The LLM only writes prose.
6. All three gate paths run on stage:
   - **MATCH →** pay → receipt → memory updated.
   - **CHANGED →** pause → exact term diff → re-approve.
   - **Amount over cap →** blocked.
7. A Pine sandbox payment really executes (or the documented fallback runs, see S07 §5), and the receipt is stored.
8. The Gnani call resolves one `unknown` and the recommendation's confidence visibly updates.
9. The audit timeline shows every step, and its hash chain verifies.

---

## 2. Locked decisions

| # | Decision |
|---|---|
| D1 | Track: **Product Build**. Two coders using AI agents. Work is self-selected from dependency waves (§9), not assigned to people. |
| D2 | Rails: **Pine Labs P3P is built first** (Grantex consent, UPI One-Time Mandate, P3P 402 flow, receipt). **Gnani ships before the finale** as one insurer-clarification call (Round 1 named voice as load-bearing). **Delhivery: no role**, with the reason stated in the deck. |
| D3 | The payment safety check (contract-conditioned payment) is **in scope with realistic scenarios** (§8). |
| D4 | Demo data is **synthetic**, because Ken bans real customer data. The user's real policy is used only for private testing, from a gitignored `private/` folder. |
| D5 | Stack: **Python core** (FastAPI), **TypeScript payments and insurer-sim** (Pine's P3P client SDK only exists for TS), **Next.js web**. The demo runs locally; a VPS is optional later. |
| D6 | LLM: **Gemini or OpenAI** behind one adapter. The default provider is set by an env var. No provider-specific logic outside the adapter. Every LLM feature has a deterministic fallback so the demo runs with the LLM switched off. |
| D7 | MODIFY supports only **sum-insured change** and **migration within the same insurer**. No rider or deductible changes. |
| D8 | Network hospitals: one hard constraint, **"preferred hospital must be cashless-network"**, using lists captured by hand for Mumbai. |
| D9 | Corpus: **10 products from 6 insurers** (§7). Terms are extracted offline, excerpts are checked by code, and decision-critical fields are verified by a human. |
| D10 | Scope stretch (only after S12 passes): 2 claim stress-test scenarios, and a read-only Claim Mode preview screen. |

---

## 3. Changes vs `Handoff.md`

These are the regulatory corrections and design changes that implementing agents must follow.

1. **Moratorium is 60 continuous months.** Ported and migrated tenure counts. A sum-insured enhancement starts a fresh 60 months for the enhanced portion only (REG Sch III 8).
2. **Portability window: 30 to 60 days before renewal.** An insurer may accept a request up to 15 days before renewal (MC-PPI 24.2). The handoff's implied 45–60 days is wrong.
3. **The initial waiting period is not regulatory any more.** Read it per product from the wording. Never hard-code 30 days.
4. **Porting and migration may be underwritten**, as follows:
   - Porting may always be underwritten (REG 10.2).
   - Migration may be underwritten if continuous cover is under 36 months (REG 10.1).
   - Either way, the engine emits `TARGET_UNDERWRITING` as an unknown.
5. **Continuity is tracked per member and per sum-insured tranche.** Waiting periods and moratorium restart only for the enhanced portion.
6. **Canonical product source.** It is the insurer's own policy wording and CIS PDF, keyed by **the UIN printed inside the PDF** (URLs and marketing pages carry stale UINs). IRDAI has no machine-readable product list.
7. **Product lineage is curated, not derived from the UIN.** Revisions can change the whole UIN; for example, Care Supreme went `CHIHLIP23128V012223` → `CHIHLIP27061V032627`. The corpus manifest carries `product_family_id`.
8. **Scoring uses only human-verified Tier A fields.** Extraction is not trusted on its own. The 32-field schema is kept, split into Tier A (decides) and Tier B (displayed only). See S00.
9. **Pine rail is UPI One-Time Mandate (OTM)**, which is capped at ₹1 lakh and lists insurance as a use case. **Not UPI ReservePay**, which is capped around ₹10k.
10. **Final terms come from `insurer-sim`**, a simulated insurer that is labelled as simulated in the UI. It is also the **P3P merchant**. CoverageOS is the P3P client acting for the policyholder. No real insurer exposes a bind or proposal API.
11. **The hero gate scenario is grounded in real wording** (§8). It is not an invented co-pay.
12. **Porting is never recommended purely for price** unless the explicit savings threshold is met and continuity risk is low. Porting's minimum risk is medium, so by default a price-only port is never recommended. This encodes the Round 1 insight.

---

## 4. Scope

**In:**
- Retail health indemnity policies, individual and family floater, in Mumbai.
- Upload of PDF or image.
- Privacy gate and identity vault.
- Corpus pipeline.
- Schedule extraction and reconstruction.
- Insurance Memory.
- Continuity engine.
- Hard constraints, comparison and decision.
- Explanation.
- Approval, gate and diff.
- Pine P3P payments.
- Insurer-sim.
- Audit log.
- Web UI (10 scenes).
- Gnani verification call.
- E2E scenario tests.

**Out** (do not build):
- Email or inbox access.
- Claim filing, cashless or grievance.
- Life, motor, group, critical illness, top-up.
- Live quotes or scraping of aggregators and insurer portals.
- CAPTCHA or login automation.
- Medical advice.
- Autonomous switching or payment without approval.
- Editing disclosures.
- Multi-user auth. There is a single local demo user; household roles are modelled as data.
- Delhivery.

---

## 5. Architecture

```
apps/web (Next.js :3000)
   │ REST + SSE (contracts from packages/contracts)
   ▼
services/core (FastAPI :8000) ──────────────► LLM adapter (Gemini|OpenAI) — masked text only
   │  privacy · ingestion · corpus registry · extraction · memory
   │  continuity · decision · explanation · approval/gate · audit · verification
   │
   ├── data/core.db (SQLite, reasoning store — no raw PII)
   ├── data/vault.db (SQLite, identity vault, encrypted values)  ← only privacy module may open
   ├── corpus/ (versioned product docs, verified terms, quotes, networks)
   │
   ├──► services/payments (Fastify :8100)  — Grantex consent, UPI OTM mandate, P3P client
   │         │ P3P 402 flow
   │         ▼
   └──► services/insurer-sim (Fastify :8200) — renewal/proposal final terms, scenarios,
             P3P merchant route (p3p-server-sdk), Pine UAT
```

### 5.1 Trust boundaries

- **Raw documents and vault:** only `core/privacy` reads or writes them.
- **LLM:** receives masked text or already-structured non-PII JSON only. Every call is logged to `data/llm_log.jsonl`, and S12 scans that log for PII.
- **Payments service:** will not execute without a `gate_token` (HMAC) issued by core's gate on `MATCHED` (S06 §4).
- **Insurer-sim:** knows nothing about the identity vault. It sees tokens only.

### 5.2 Ports and env

Every service reads `.env` at the repo root; `.env.example` is committed. Ports:

| Service | Port |
|---|---|
| web | 3000 |
| core | 8000 |
| payments | 8100 |
| insurer-sim | 8200 |

Key env vars:
- `LLM_PROVIDER`, `LLM_MODEL`, `GEMINI_API_KEY`, `OPENAI_API_KEY`
- `VAULT_KEY`
- `GATE_HMAC_SECRET`
- `PINE_MODE=sandbox|mock`, `PINE_CLIENT_ID`, `PINE_CLIENT_SECRET`, `PINE_MERCHANT_ID`
- `GRANTEX_*`
- `GNANI_*`
- `DEMO_TODAY`: freezes "today" for deterministic dates.

---

## 6. End-to-end flow

```
1  POST /api/documents (upload)           → raw encrypted in vault; AuditEvent document.uploaded
2  privacy.mask(document)                 → MaskedDocument + RedactionReport; residual scan must pass (fail closed)
3  extraction.extract_schedule(masked)    → PolicySchedule (+Evidence; low-confidence fields flagged)
4  corpus.match(uin|insurer+name)         → ProductVersion (exact | family_version_mismatch | unmatched)
5  memory.reconstruct(schedule, product)  → Household, PolicyRecord(resolved_terms), ContinuityLedger
6  user confirms flagged fields + household constraints (UI)
7  decision.analyse(policy_id)            → candidates → ContinuityReport per candidate
                                           → hard constraints → comparison → rules → Recommendation
8  explanation.render(recommendation)     → validated prose (or template fallback)
9  [optional] verification.call(unknown)  → Gnani call → Evidence(insurer_communication) → re-analyse
10 POST approvals                         → ApprovalSnapshot(terms_hash) → Grantex consent → OTM mandate ACTIVE
11 POST approvals/{id}/execute            → gate: fetch FinalTerms from insurer-sim → diff
       MATCH   → gate_token → payments.execute → P3P 402 → pay → receipt
       CHANGED → PAUSED (diff shown) → re-approve → new snapshot → (new mandate if amount rises) → 11
12 memory.apply_execution(receipt, final_terms) → new PolicyRecord version, ledger updated, next renewal set
   Every step appends a hash-chained AuditEvent.
```

---

## 7. Corpus (10 products)

Taken from `docs/research/2026-09-17-corpus-shortlist.md`. Each product is keyed by the UIN inside its PDF.

| id | Insurer | Product | UIN (from PDF) | Role |
|---|---|---|---|---|
| star-fho | Star Health | Family Health Optima | SHAHLIP26046V092526 | **Current-policy anchor (household A)** |
| star-superstar | Star Health | Super Star | SHAHLIP27049V022627 | Migration target for A |
| hdfc-optima-restore | HDFC ERGO | Optima Restore | HDFHLIP26055V102526 | Legacy |
| hdfc-myoptima-secure | HDFC ERGO | my:Optima Secure | HDFHLIP26058V082526 | Port target |
| niva-reassure-2 | Niva Bupa | ReAssure 2.0 | NBHHLIP27054V032627 | Legacy |
| niva-reassure-3 | Niva Bupa | ReAssure 3.0 | NBHHLIP26047V012526 | Port target ("better isn't free") |
| care-care | Care Health | Care | CHIHLIP26055V092526 | **Current-policy anchor (household B)** |
| care-supreme | Care Health | Care Supreme | CHIHLIP27061V032627 | Port/migration target |
| icici-elevate | ICICI Lombard | Elevate | UNVERIFIED (V05 vs V06) | Port target. **Swap for Tata AIG MediCare Premier (TATHLIP26052V052526) if the PDF can't be pulled from a browser by 22 Sep.** |
| abhi-activ-one | Aditya Birla | Activ One (NXT) | ADIHLIP27048V022627 | Port target |

**Reserves:** Tata AIG MediCare Premier; ManipalCigna Sarvah Param (MCIHLIP27040V032627).

---

## 8. Demo households and gate scenarios

The fixtures are synthetic; exact data is in S00 §6. Recommendation outcomes **are not hard-coded**. They follow from verified terms and quotes. If real captured quotes change the outcome, the demo story adapts and the data is never tuned to force it.

**Household A (hero), Andheri, Mumbai.**
- **Policy:** Star Family Health Optima floater, 5L sum insured, continuously with Star since 2019-11-01. Renewal is 2026-11-01, and `DEMO_TODAY` is 2026-09-25 (37 days before, inside the portability window).
- **Members** (ages at policy start; one year older on `DEMO_TODAY`):
  - `MEMBER_01`: father, 63, policyholder.
  - `MEMBER_02`: mother, 61, declared hypertension at entry.
  - `MEMBER_03`: daughter, 28, manages the policy.
- **Constraints:**
  - Hard: minimum sum insured 10L; no room-rent cap (the user can toggle it in the UI); preferred hospital is cashless-network; premium ceiling (set after quotes are captured).
- **Story:** the current policy fails the 10L minimum and carries a ₹5,000/day room cap. The engine shows:
  - **Survives:** the 6+ years of moratorium, served PED waits, and bonus credits.
  - **Resets:** a fresh PED wait and moratorium on any enhanced 5L tranche.
  - **Uncertain:** underwriting on port.
- **Likely outcome:** MODIFY/MIGRATE, e.g. Star Super Star at 10L, because it keeps continuity without the port underwriting risk. This is only likely, not fixed.

**Household B (secondary), same city.** Care (base plan) floater, with one claim settled after the renewal notice was issued.

**Gate scenarios in insurer-sim.** Each scenario is a mutation applied to verified terms, with a documented real-world basis.

| Scenario | Path | What changes in the final terms | Real basis | Pine alone would… | CoverageOS |
|---|---|---|---|---|---|
| `match` | any | nothing | — | pay | pays |
| `room_rent_modified` **(HERO)** | A → MIGRATE | final proposal has the optional Room Rent Modification applied (Any room → Single private A/C). **Premium is lower.** | Super Star PW p.31 optional cover; channels apply discount options | **pay** (under cap) | **PAUSE**, shows the diff, asks again |
| `bonus_reduced_after_claim` | B → RENEW | NCB falls from 20% to 10% after a claim settled post-notice, so effective sum insured drops; premium is the same | Care CIS p.4: NCB falls 10% after a claim | **pay** | **PAUSE** |
| `port_underwriting_loading` | A → PORT | the new insurer accepts with a premium loading for MEMBER_02's declared condition, so the premium exceeds the approved amount | REG Sch III 10.2: port is subject to underwriting | block (over cap) | PAUSE (material) and re-approve with a new mandate |
| `version_revised` | any | final quote cites a newer UIN version; terms are the same | insurers revise versions | pay | informational note, pays |

The hero was changed from "product revised adds a room cap" to `room_rent_modified`. It shows the same thing (worse terms under the cap) but is grounded in an optional cover in the real Super Star wording rather than an invented revision.

---

## 9. Sections, dependencies and parallel waves

| Section | Title | Depends on | Owns paths |
|---|---|---|---|
| S00 | Contracts, schema freeze, repo skeleton, fixtures | — | `packages/contracts/**`, `services/core/app/contracts/**`, `fixtures/**`, root tooling |
| S01 | Ingestion and privacy gate | S00 | `services/core/app/ingestion/**`, `services/core/app/privacy/**` |
| S02 | Corpus pipeline and verification CLI | S00 | `services/core/app/corpus/**`, `corpus/**` |
| S03 | Schedule extraction, reconstruction, Insurance Memory | S00 (mocks); S01 and S02 for integration | `services/core/app/extraction/**`, `services/core/app/memory/**` |
| S04 | Continuity engine | S00 | `services/core/app/continuity/**` |
| S05 | Constraints, comparison, decision, explanation | S00 (mocks); S03 and S04 for integration | `services/core/app/decision/**`, `services/core/app/explanation/**`, `services/core/app/llm/**` |
| S06 | Approval snapshot, contract diff, gate | S00; S07 and S10 contracts | `services/core/app/gate/**` |
| S07 | Payments service (Pine P3P) | S00 | `services/payments/**` |
| S08 | Core API, jobs, audit log, DB | S00 | `services/core/app/api/**`, `services/core/app/audit/**`, `services/core/app/db/**` |
| S09 | Web app (10 scenes) | S00 (mock API); S08 for integration | `apps/web/**` |
| S10 | Insurer-sim and scenarios | S00 | `services/insurer-sim/**` |
| S11 | Gnani verification call | S00, S03, S08 | `services/core/app/verification/**`, `services/voice/**` (if needed) |
| S12 | E2E tests, hardening, demo pack | all | `tests/e2e/**`, `docs/demo/**` |

**Waves.** Within a wave, sections run in parallel with separate agents.

- **Wave 0 (Sep 18–19):** S00, done by one agent or pair. Nothing else starts until the contracts are merged.
- **Wave 1 (Sep 20–26):**
  - Start S07 and S10 early, because the Pine sandbox is the largest external unknown.
  - S01, S02, S04, S07, S08, S09 (against the mock API), S10.
- **Wave 2 (Sep 26–Oct 1):** S03, S05, S06. **Milestone M2 on 1 Oct:** the full happy path runs end to end with `PINE_MODE=sandbox`.
- **Wave 3 (Oct 1–6):** S11, S12, the gate scenarios in the UI, and stretch items only if S12 is green. **Freeze on 6 Oct.**

**Collision rule.** A section edits only the paths it owns. To change a shared contract:
1. Open a small PR against `packages/contracts` and `services/core/app/contracts`.
2. Regenerate the TS types.
3. Tell the other agent.

---

## 10. Shared conventions (binding for all sections)

- **Money:** integer **paise** (`*_paise: int`) in all contracts, DB rows and APIs. Formatting to ₹ happens in the UI only. Premiums state `gst_included: bool`.
- **Dates:** ISO `YYYY-MM-DD` strings. Timestamps are ISO 8601 UTC. "Today" always comes from `clock.today()`, which honours `DEMO_TODAY`.
- **IDs:** prefixed ULIDs:
  - `hh_` household, `pol_` policy, `doc_` document, `ev_` evidence, `rec_` recommendation
  - `cand_` candidate, `apr_` approval, `pay_` payment, `aud_` audit, `job_` job, `ver_` verification
- **PII tokens:** `MEMBER_01`, `POLICY_01`, `PHONE_01`, `EMAIL_01`, `ADDRESS_01`, `PERSON_01` (non-member third party). They are stable within a household. Redacted identifiers become `[REDACTED:<CATEGORY>]`.
- **Enums:** lower_snake strings, defined once in S00 and imported everywhere.
- **Errors:** `{"error": {"code": "UPPER_SNAKE", "message": str, "details": {}}}` with appropriate HTTP status.
- **Logging:** structured JSON. **Never log raw document text, vault values or LLM prompts containing text.** Log IDs and tokens only.
- **Evidence:** every non-trivial fact carries `evidence_ids`. The UI renders "no evidence" as a visible warning, never silently.
- **Honesty labels:** anything simulated is labelled in the UI with a "Simulated" chip. That covers insurer-sim, `PINE_MODE=mock` and a role-played helpdesk.
- **Determinism:** the continuity, constraints, comparison, decision, diff and gate modules are pure functions of their inputs plus `clock`. No LLM calls inside them.
- **Tests:** pytest (core) and vitest (TS). Each section's acceptance tests are listed in its sheet and must pass before merge.

---

## 11. Human-only tasks

These are tracked in `tasks/todo.md` and summarised here. They block specific sections:

| Task | Blocks |
|---|---|
| Round 2 brief from Ken | the deadline plan |
| Pine sandbox keys, merchant id, Grantex access, office-hours questions | S07 sandbox mode |
| Gnani API access (outbound calls? Hindi STT/TTS?) | S11 design choice |
| ICICI Elevate PDF via browser, or swap in Tata AIG | S02 |
| Second-read items (4 listed in the shortlist) | S02 verification |
| Quote capture for 2 personas × 10 products, with screenshots | S05 real outcomes |
| Tier A verification in the CLI | S05 scoring |
| Network status of 2–3 preferred Mumbai hospitals per insurer | constraint D8 |
| Real policy (private, consented) | S01/S03 private testing |
| 5–10 consented user interviews | "Evidence" judging criterion; the Round 1 dossier states its composites are not interviews |
| Deck and recorded backup demo | finale |

---

## 12. Risks

| Risk | Mitigation |
|---|---|
| OTM mandate can't be approved in the Pine sandbox, or debits fail with a generic `FAILED` | Spike on day 1 of Wave 1. Ask in office hours. Documented fallback: card pre-auth plus capture, or hosted-checkout order (S07 §5). The gate logic is unchanged. |
| Round 2 deadline earlier than 6 Oct | M2 happy path by 1 Oct is designed as a submittable build; Waves 3+ are additive. |
| Quote capture needs OTP or phone numbers, and insurers call back | Use a team member's number. Stop before the proposal or payment step. Record only the premium screen. |
| LLM extraction errors | Only human-verified Tier A fields are scored; excerpts are verified by code; deterministic fallbacks exist. |
| PII leak to the LLM | Fail-closed residual scan and an LLM log scan test (S12). |
| Gnani API doesn't support outbound calls | S11 option B: browser voice session using Gnani STT/TTS with a role-played helpdesk, labelled as simulated. |
| Over-scoping | Stretch items (D10) are blocked until S12 is green. Section sheets carry explicit "do not build" lists. |

---

## 13. Open questions

Flag these; do not invent answers.

- **Q1:** Round 2 deliverables and deadline (Ken).
- **Q2:** Can a P3P payment or Grantex grant carry custom metadata such as `terms_hash`? If not, the hash goes in our own merchant request header (S10) and the deck's ask becomes "native terms binding".
- **Q3:** Pine sandbox test VPA or card for approving an OTM mandate.
- **Q4:** Gnani access level: voice-agent outbound calls vs STT/TTS only; Hindi/Hinglish support.
- **Q5:** ICICI Elevate current UIN version.
- **Q6:** GST treatment shown on captured quotes. Record it as shown; do not assume.
