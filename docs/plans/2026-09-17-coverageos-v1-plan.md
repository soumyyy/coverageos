# CoverageOS V1: Master Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement plans task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One complete, locally running demo (household A) by the 6 Oct 2026 freeze:
1. Upload → privacy gate → policy reconstruction → Insurance Memory.
2. Continuity proof → current policy vs 3 alternatives → RENEW / MODIFY-MIGRATE / PORT, with evidence-backed reasons for every option.
3. Gnani voice call: explain the choice to the elderly policyholder and record the confirmation.
4. Approval → final-terms re-check → Pine P3P payment or pause → memory update.

**Revision R1 (2026-09-19):** Pine (with the gate and insurer-sim) is built first as a rail slice. Gnani is a thin household voice layer. The corpus is 4 core products. Household A is the only demo path. Claim Mode is deck-only. See the master spec's "Revision R1" section.

**Architecture:** Four local services.
- Python FastAPI `core` holds all reasoning. Deterministic engines; the LLM writes prose only.
- TS `payments`: Pine P3P client, Grantex, UPI OTM.
- TS `insurer-sim`: simulated insurer and P3P merchant.
- Next.js `web`: 10 scenes.

Contracts are Pydantic models, exported to JSON Schema and then TS types.

**Tech Stack:**
- Python 3.12, uv, FastAPI, Pydantic v2, SQLAlchemy 2 + SQLite, PyMuPDF, Tesseract, Presidio/spaCy, rapidfuzz, pytest + Hypothesis.
- Node 22, pnpm, TypeScript 5, Fastify, vitest.
- Next.js App Router, Tailwind, shadcn/ui, TanStack Query, MSW, Playwright.
- Gemini or OpenAI (adapter).
- Pine Labs P3P SDKs, Grantex, Gnani APIs.

**Spec:** `docs/specs/2026-09-17-coverageos-v1-design.md` plus `docs/specs/sections/S00…S12`. Read the master spec §3 (corrections) and §10 (conventions) before any task.

## Global Constraints

- Money is integer paise everywhere (`*_paise`). Format to ₹ only in the UI.
- Dates are ISO `YYYY-MM-DD`. "Today" comes only from `app.clock.today()` / `DEMO_TODAY`.
- IDs are prefixed ULIDs: `hh_ pol_ doc_ ev_ rec_ cand_ apr_ pay_ aud_ job_ ver_`.
- PII tokens: `MEMBER_nn POLICY_nn PHONE_nn EMAIL_nn ADDRESS_nn PERSON_nn`; `[REDACTED:<CATEGORY>]`.
- The LLM receives masked text only. `privacy.guard.assert_masked` runs before every call. Every LLM feature has a deterministic fallback (`LLM_PROVIDER=none` must work).
- No LLM calls inside `continuity`, `decision` (except explanation), `gate` or `audit`.
- Only human-verified Tier A fields are used for scoring.
- Ports: web 3000, core 8000, payments 8100, insurer-sim 8200.
- Errors: `{"error":{"code":"UPPER_SNAKE","message":str,"details":{}}}`.
- Never log raw document text or vault values.
- Simulated things carry a visible "Simulated" label.
- No payment without a fresh re-check and a valid gate token.
- A section edits only the paths it owns (master spec §9). Shared contract changes go through a contracts PR.

---

## 0. How the two of you run this

1. **Pick work** from the current wave (§2). Before starting, put your name on the section in `tasks/todo.md` and push, so the other person sees it.
2. **One section = one branch = one git worktree:** `git worktree add ../cos-S04 -b sec/S04-continuity`.
3. **Detailed plan first.**
   - S00 and S04 already have detailed plans in `docs/plans/sections/`.
   - For any other section, the first step is: *"Use superpowers:writing-plans on `docs/specs/sections/SXX-*.md` → save to `docs/plans/sections/SXX-plan.md`"*.
   - Review that plan (5 min skim) before executing it.
4. **Execute** with superpowers:subagent-driven-development, one fresh subagent per task. TDD throughout.
5. **Definition of done for a section:**
   - All acceptance tests in its spec sheet pass.
   - `make test` is green.
   - No edits outside the owned paths.
   - `/code-review` run and findings addressed.
   - Merged into `master` with a PR description listing acceptance tests → test names.
6. **Contracts change protocol.**
   1. Branch `contracts/<change>`.
   2. Edit `services/core/app/contracts`.
   3. `make contracts`.
   4. Update `fixtures/api` if affected.
   5. PR, then tell the other person.
   6. Section branches rebase.
   - Keep these rare and small.
7. **Daily 10-minute sync:** what merged, what's blocked, and whether human tasks (§4) are unblocking.

---

## 1. File structure (locked)

```
apps/web/                               S09
services/core/app/
  contracts/  clock.py  ids.py          S00
  ingestion/  privacy/                  S01
  corpus/                               S02
  extraction/  memory/                  S03
  continuity/                           S04
  decision/  explanation/  llm/         S05
  gate/                                 S06
  api/  audit/  db/  jobs/  main.py     S08
  verification/                         S11
services/core/tests/<same package names>/
services/payments/                      S07
services/insurer-sim/                   S10
services/voice/                         S11 (only if needed)
packages/contracts/                     S00
corpus/                                 S02 (+ human capture)
fixtures/                               S00 (sections may ADD fixtures under fixtures/<section>/)
tests/e2e/   docs/demo/                 S12 (scenarios.md → S10, voice-script.md → S11)
```

---

## 2. Waves and milestones

| Wave | Dates | Sections (parallel within wave) | Exit milestone |
|---|---|---|---|
| 0 | Sep 19–20 | S00; **in parallel:** S07.1 Pine spike, S11.1 Gnani spike | **M0:** contracts merged; `make setup && make test` green; fixtures exist. Both spike READMEs started. |
| 1 | Sep 20–25 | **Rail slice first:** S07, S10, S06. In parallel: S04, S01, S02 (4 core products), S08 (skeleton + audit + fixture mode), S09 (mock API) | **M1 (Sep 25):** `python -m app.gate demo` pays the household A fixture (`match`) and pauses it (`room_rent_modified`); one Pine sandbox P3P cycle recorded, **or the fallback decided by Sep 24**; privacy masks A; continuity goldens pass; web renders all 10 scenes on mocks; Gnani option A/B chosen |
| 2 | Sep 25–Oct 1 | S03, S05, S11 (voice layer), S08 integration, S09 integration | **M2 (Oct 1):** E3 happy path, including the voice confirmation, passes against real services (`PINE_MODE=sandbox` or fallback); 4 core products Tier-A verified and quoted. **This build is submittable.** |
| 3 | Oct 1–6 | S12, gate scenarios in UI, polish; expansion products only if S12 is green | **M3 (Oct 6, freeze):** E1–E8 green; demo pack done; recorded backup |
| — | Oct 7–9 | rehearsal, deck | — |

**Dependency graph:**

```
rail slice (Wave 1, first):  S07 + S10 ── S06 ──────────────┐
                                             │                │
S00 ─┬─ S01 ─┐                               │                │
     ├─ S02 ─┼─ S03 ─┐                       │                ├─ S12
     ├─ S04 ─┴───────┴─ S05 ── (real recs) ──┘                │
     ├─ S08 ──────────────────────────────────────────────────┤
     ├─ S09 ──────────────────────────────────────────────────┤
     └─ S01 + S06 + S08 ── S11 (voice) ───────────────────────┘
S07.1 and S11.1 spikes do not need S00; they start now.
```

---

## 3. Section task breakdown

Each section's detailed plan expands these tasks into test-first steps. Task boundaries here are binding so the two people and their agents don't overlap.

### S00: Contracts and skeleton (detailed plan: `docs/plans/sections/S00-plan.md`)

| # | Task | Deliverable / test |
|---|---|---|
| S00.1 | Monorepo skeleton, tooling, Makefile, health endpoints | `make setup && make test` green; 3 `/health` → 200 |
| S00.2 | `clock.py`, `ids.py` | unit tests (DEMO_TODAY honoured; prefix + ULID format) |
| S00.3 | Contracts: common, terms, corpus | round-trip tests |
| S00.4 | Contracts: privacy, memory, continuity | round-trip tests |
| S00.5 | Contracts: decision, gate, audit, verification | round-trip tests |
| S00.6 | Canonical JSON + terms hash (Py + TS) with shared vectors | vectors pass in pytest and vitest |
| S00.7 | JSON Schema export + TS type generation + drift check | `make contracts` twice → no diff |
| S00.8 | Fixtures: corpus_min, households A/B, schedule PDF generator (text + scanned), api examples | schema validation test; PII-location grep test |

### S01: Ingestion and privacy gate

| # | Task | Tests (spec S01 §4) |
|---|---|---|
| S01.1 | Encrypted upload store + vault (Fernet, HMAC lookup, stable tokens) | 5, 7 |
| S01.2 | PDF text extraction + OCR fallback + doc_type classifier | 2 (partial) |
| S01.3 | Detectors: label-anchored, pattern+validators (Verhoeff), name propagation | 3 |
| S01.4 | Presidio NER with corpus allowlist | 4 |
| S01.5 | Transformer (tokenise/generalise/redact) + RedactionReport | 1 |
| S01.6 | Residual scan (fail closed) + `guard.assert_masked` | 6 |
| S01.7 | Performance check + scanned-image path | 2, 8 |

### S02: Corpus pipeline

| # | Task | Tests (S02 §6) |
|---|---|---|
| S02.1 | `manifest.yaml` (with `tier: core\|expansion\|reserve`) + `insurers.yaml` from the shortlist; `fetch` command with UIN-in-PDF check, default `--tier core` | 1 |
| S02.2 | Page text store + excerpt verifier | 2 |
| S02.3 | Extraction command (grouped prompts, CIS-first merge, caching); uses the S05 LLM adapter interface (stub until merged) | extraction on corpus_min with FakeLLM |
| S02.4 | `verify` interactive CLI → `terms.verified.json` | CLI test with scripted input |
| S02.5 | `quote add`, `network add`, `status`, `lint` | 4, 6 |
| S02.6 | `CorpusRegistry` incl. `match()` | 3 |
| S02.7 | Run fetch and extract on the **4 core products**; hand to humans for verification; golden spot checks after verification. Expansion products only after M3. | 5 |

### S03: Extraction, reconstruction, memory

| # | Task | Tests (S03 §5) |
|---|---|---|
| S03.1 | Deterministic parsers (money, dates, UIN, labels, member table) | 2 |
| S03.2 | Schedule extractor: deterministic pass + LLM fill + excerpt verify + needs_confirmation | 1, 7 |
| S03.3 | `MemoryRepo` protocol + in-memory repo | used by 3–6 |
| S03.4 | Reconstruct: match, resolved_terms, renewal date, ledgers (gap handling) | 3, 4 |
| S03.5 | `apply_confirmations` | 5 |
| S03.6 | `apply_execution` (uses S04 `apply_action_to_ledgers`) | 6 |

### S04: Continuity engine (detailed plan: `docs/plans/sections/S04-plan.md`)

| # | Task | Tests (S04 §6) |
|---|---|---|
| S04.1 | Date maths (`months_between`, days) + rule registry | unit |
| S04.2 | Test builders + golden-case harness | harness |
| S04.3 | Renew, grace and SI change rules | G1, G8, G9, G12 |
| S04.4 | Migration rules | G2, G3, G7, G13 |
| S04.5 | Portability rules + risk level | G4, G5, G6, G10, G11 |
| S04.6 | `apply_action_to_ledgers` + property tests | Hypothesis |

### S05: Decision and explanation

| # | Task | Tests (S05 §8) |
|---|---|---|
| S05.1 | LLM adapter (Gemini, OpenAI, Fake), guard hook, JSONL log, retries | 10 |
| S05.2 | Candidate generation + eligibility | part of 1–3 |
| S05.3 | Hard constraints | part of 1–3 |
| S05.4 | Effective co-pay + dimension comparison + material issues | 5 |
| S05.5 | Decision rules + confidence + inputs_hash + `analyse()` | 1, 2, 3, 4, 6, 7 |
| S05.5b | Verdict reasons for every candidate, each with evidence (§6.1) | 11 |
| S05.6 | Explanation template + LLM + validator | 8, 9 |

### S06: Approval and gate (Wave 1, rail slice)

| # | Task | Tests (S06 §7) |
|---|---|---|
| S06.1 | ComparableTerms builder + sorting + hash; emit `fixtures/comparable_terms_vectors.json` | 2 |
| S06.2 | `diff_terms` + message templates | 1 |
| S06.3 | Gate token issue/verify; emit `fixtures/gate_token_vectors.json` | 6 |
| S06.4 | Approval creation (eligibility, unknown acknowledgement, **policyholder confirmation rule**) | 7, 9 |
| S06.5 | State machine + clients (httpx, mocked) + amount guard + concurrency | 3, 4, 5, 8 |
| S06.6 | Rail slice CLI `python -m app.gate demo --scenario …` against S07/S10 (mock, then sandbox) on the household A fixture recommendation | 10 |

### S07: Payments (Pine), main rail: spike in Wave 0, build in the Wave 1 rail slice

| # | Task | Tests (S07 §7) |
|---|---|---|
| S07.1 | **Sandbox spike** (1 day; start now; read docs and SDKs even before keys arrive) → `spike/README.md` | recorded samples |
| S07.2 | Fastify skeleton, SQLite store, mode switch, mock Pine + mock Grantex | 1 (mock) |
| S07.3 | Consents + mandates (sandbox + mock) | 5 |
| S07.4 | Gate token verification (TS) against Python vectors | 2, 3, 6 |
| S07.5 | P3P client execute flow + idempotency + debit polling + webhooks | 1, 4 |
| S07.6 | Fallback checkout mode (only if the spike fails by **Sep 24**) | fallback test |
| S07.7 | Sandbox smoke run, save receipt | 7 |

### S08: API, audit, DB

| # | Task | Tests (S08 §7) |
|---|---|---|
| S08.1 | DB models + Alembic + JSON column validation | round-trip |
| S08.2 | Audit append + chain verify + PII guard | 3, 4 |
| S08.3 | Jobs + SSE | 5 |
| S08.4 | Routes in fixture mode (all endpoints) | 2 |
| S08.5 | Wire routes to S01/S02/S03 (upload job, policies, confirmations, evidence, corpus pages) | 1 (partial) |
| S08.6 | Wire S04/S05 (analysis job), S06 (approvals, execute, mandate poller), demo reset | 1, 7 |
| S08.7 | DB PII scan test | 6 |

### S09: Web

| # | Task | Tests (S09 §6) |
|---|---|---|
| S09.1 | Next.js app shell, stepper, audit timeline (SSE), MSW mocks from fixtures, `formatINR` | 4 |
| S09.2 | Evidence drawer (corpus, user doc, rule, voice) | 2 |
| S09.3 | Scenes 1–3 | 1 (partial) |
| S09.4 | Scenes 4–6 (constraints editor, compare with current + 3 alternatives and "Why this / Why not this" per option, decide, "Choose this instead") | 1 (partial), 2 |
| S09.5 | Scenes 7–10 (approve + policyholder voice panel + consent/QR, gate paused panel, pay receipt, memory tranche timeline) | 3, 6 |
| S09.6 | Operator panel + error/blocked states | — |
| S09.7 | Integration against the real API | 5 |

### S10: Insurer-sim (Wave 1, rail slice)

| # | Task | Tests (S10 §6) |
|---|---|---|
| S10.1 | Fastify skeleton, corpus + quote loader, quote store | — |
| S10.2 | TS ComparableTerms builder (product-derived fields) against S06 vectors | 1 |
| S10.3 | Scenario engine (`match`, `room_rent_modified`, `port_underwriting_loading`, `version_revised`) + `docs/demo/scenarios.md` | 2, 3, 6 |
| S10.4 | P3P merchant route (mock, then sandbox per the S07 spike) + terms-hash check | 4, 5 |

### S11: Gnani household voice confirmation (spike in Wave 0, build in Wave 2)

| # | Task | Tests (S11 §7) |
|---|---|---|
| S11.1 | Gnani access spike (half a day; keys exist) → Hindi sample, choose option A or B | 7 |
| S11.2 | Script templates (Hindi + English, money in words, guard) + FakeVoiceClient | 4 |
| S11.3 | `request` / `complete`: transcript masking, outcome classifier, evidence, audit | 1, 2, 3, 5 |
| S11.4 | Real voice client (option A or B) + scene 7 panel + drawer rendering | 6 |
| S11.5 | Human: write and native-check the Hindi script in `docs/demo/voice-script.md`; rehearse with the teammate who plays the father | — |
| S11.6 | Optional, only if Wave 2 has time: `pause_notice` call on gate pause | — |

### S12: E2E and demo pack

| # | Task | Tests (S12) |
|---|---|---|
| S12.1 | Playwright harness: start all services, reset, invariant checks | §3 |
| S12.2 | E3, E8 (happy path, LLM off) | E3, E8 |
| S12.3 | E1, E2, E6 (hero pause, re-approve, version revised) | E1, E2, E6 |
| S12.4 | E4 (policyholder voice), E5, E7 | E4, E5, E7 |
| S12.5 | `make demo`, hardening checklist, sandbox run E9 | §4 |
| S12.6 | Demo pack docs + recorded backup | §5 |

---

## 4. Human tasks that gate engineering

These are tracked in `tasks/todo.md`. If one is late, keep going in mock mode and flag it in the daily sync.

| Needed by | Human task | Unblocks |
|---|---|---|
| **Sep 19 (today, most urgent)** | Pine test-mode keys, merchant id, Grantex access into `.env` (all still empty); book office hours | S07.1, S07.7, the rail slice in sandbox mode |
| Sep 20 | A teammate's phone number as `DEMO_CALLEE_PHONE`; that teammate plays the father | S11 option A |
| Sep 20 | A Gemini or OpenAI key in `.env` (still empty; everything has a fallback) | S02.3 extraction, S05.6 explanation |
| ~~Sep 20~~ done 18 Sep | Gnani API keys obtained; capability questions answered during the S11.1 spike | S11.1 |
| Sep 22 | Second read: Star FHO room-rent SI bands | S02 verification |
| Sep 24 | Quote capture: persona A × 4 core products × 5L and 10L (8 screenshots) | S05 real outcomes |
| Sep 25 | Network capture for 2–3 Mumbai hospitals at Star, HDFC ERGO and Care | D8 constraint |
| Sep 26 | Tier A verification for the 4 core products (`python -m app.corpus verify`, about 2 hours) | S05 scoring |
| Oct 3 | Hindi voice script written and checked by a native speaker; live rehearsal of the call | S11.5 |
| Oct 3 (optional) | Real answer on bonus transfer for Star FHO → Super Star (for the deck and the acknowledged unknown) | deck |
| Oct 5 | 5–10 consented interviews summarised | deck Evidence |

---

## 5. Self-review record

- **Spec coverage:** every S00–S12 acceptance test maps to a task above. Success criteria 1–10 in the master spec map to S12 E1–E9 and the §3 invariants (criterion 8 → E4; criterion 10 → invariant 3 and S05 test 11).
- **Placeholders:** none in the task tables. Per-section code lives in the detailed plans, and each section's first task is to write that plan from a fully specified sheet.
- **Name consistency:** interfaces referenced here (`assert_masked`, `apply_action_to_ledgers`, `evaluate`, `analyse`, `diff_terms`, `issue_gate_token`, `CorpusRegistry.match`) match the section sheets.
