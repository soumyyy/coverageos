# S12: End-to-end tests, hardening, demo pack

- **Wave:** 3. Start scaffolding the E2E harness in Wave 2.
- **Depends on:** all sections.
- **Owns:** `tests/e2e/**`, `docs/demo/**` (except `scenarios.md`, owned by S10, and `voice-script.md`, owned by S11), `Makefile` targets `e2e` and `demo`

## 1. Purpose

Prove the master spec's §1.1 success criteria automatically. Make the demo **boringly reliable**, and prepare the finale artefacts.

## 2. E2E suite (Playwright, driving the web app + all 4 services; `make e2e`)

Run with `DEMO_MODE=1`, `DEMO_TODAY=2026-09-25`, `LLM_PROVIDER=fake` (recorded) and `PINE_MODE=mock` by default. A tagged `@sandbox` run uses the Pine UAT.

| Test | Steps | Asserts |
|---|---|---|
| E1 Hero pause | reset → household A upload → confirm fields → set constraints → analysis → policyholder confirms via FakeVoice → approve chosen candidate → scenario `room_rent_modified` → execute | state `paused_terms_changed`; UI shows room_rent change; **payments `/payments/execute` never called** |
| E2 Re-approve and pay | continue E1 → scenario `match` for new quote → re-approve → execute | `paid` → `memory_updated`; receipt stored; memory shows new version, 2 tranches, next renewal |
| E3 Happy path | reset → A → approve → scenario `match` → execute | paid without pause |
| E4 Policyholder voice | A → analysis → FakeVoice "nahi" → approve blocked (`POLICYHOLDER_NOT_CONFIRMED`) → FakeVoice "haan" / "haan, sahi hai" → approve | the approval carries `policyholder_confirmation_evidence_id`; the voice evidence opens in the drawer with the script and the answer lines |
| E5 Over cap | household A → choose an eligible port candidate via "Choose this instead" (scene 5) → approve → scenario `port_underwriting_loading` → execute | paused; re-approve requires new consent + mandate (amount > previous) |
| E6 Version revised | A → scenario `version_revised` | matched with informational note; paid |
| E7 Privacy fail-closed | upload seeded bad fixture | blocked screen; no LLM log entries for that doc |
| E8 LLM off | `LLM_PROVIDER=none` full E3 | passes, template explanation |
| E9 Sandbox (`@sandbox`, manual) | E3 with `PINE_MODE=sandbox` | real UAT receipt saved to `docs/demo/evidence/` |

## 3. Global invariant checks (run after every E2E test)

1. **PII scan:** no fixture raw PII string appears in `data/core.db`, `data/llm_log.jsonl`, `data/payments.db`, `data/insurer_sim.json` or service logs.
2. `verify_chain` is ok for every household.
3. Every fact rendered with an evidence chip resolves through `GET /evidence/:id`. The UI crawl finds no "No evidence" warnings on the hero path. **This includes the verdict reasons of all 5 options in scene 5** (R1).
4. **Reproducibility:** re-running analysis on the same inputs gives the same `inputs_hash`, action and confidence.

## 4. Hardening checklist (before the 6 Oct freeze)

- [ ] `make demo` = reset + start all services + open the browser. Cold start is under 60s on the demo laptop.
- [ ] Offline rehearsal works with `PINE_MODE=mock` and `LLM_PROVIDER=fake`. There is a network-down fallback plan.
- [ ] LLM responses for household A are cached, so a live run doesn't depend on provider latency.
- [ ] The voice call has been rehearsed live with the teammate who plays the father, and the option B browser fallback is tested on the demo laptop.
- [ ] All secrets are in `.env`. `git grep` finds no keys.
- [ ] Browser zoom and resolution are set for the projector (1440×900). Fonts are legible from 5m away.
- [ ] Operator panel hotkey rehearsed. The scenario is switched **before** execute, off-screen.
- [ ] **Recorded backup video** of the voice confirmation, E1 and E2, at 1080p, with a voice-over script.

## 5. Demo pack (`docs/demo/`)

- `demo-script.md`: a 4-minute run-of-show mapped to scenes. Contains:
  - who clicks what;
  - what is said at each scene;
  - the wow moment line: *"Pine would have paid this. The amount was within the mandate. CoverageOS stopped it because the contract changed."*
- `honesty-sheet.md`: one table of what is real vs simulated:
  - **Real:** corpus documents, rules, quotes, Pine sandbox, Gnani API.
  - **Simulated:** insurer-sim, the teammate who plays the policyholder on the voice call, the synthetic household.
  - **Illustrative:** the 18% loading and the room-rent discount if not from a source.
- `rail-asks.md`, the specific partner asks:
  - **Pine:** bind P3P credentials and Grantex grants to a terms hash; a merchant-side terms attestation; a UPI OTM limit fit for family floater premiums.
  - **Gnani:** attributable, tamper-evident consent transcripts that a payment rail can reference, and Hindi and regional-language voice consent for elderly policyholders.
  - **Delhivery:** not in core V1, with the reason.
- `evidence/`: the sandbox receipt, Gnani spike samples, quote screenshots index, and interview notes index (consented, anonymised: age band + city).
- `deck-outline.md`: problem → insight → demo → architecture (trust boundaries) → rails depth (Pine + Gnani) → asks → what we refused to automate → next (Claim Mode as future vision, the wider corpus).

## 6. Do not build

- Load testing.
- CI/CD beyond `make test` and `make e2e`.
- Cloud deployment. The VPS is optional after the freeze, and only if Ken requires a hosted URL.
