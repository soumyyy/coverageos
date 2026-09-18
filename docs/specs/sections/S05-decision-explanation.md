# S05: Constraints, comparison, decision, explanation, LLM adapter

- **Wave:** 2. The LLM adapter and the comparison/decision units can start in Wave 1 against `corpus_min` and hand-built `ContinuityReport`s.
- **Depends on:** S00. Integration needs S02 (registry), S03 (PolicyRecord) and S04 (`evaluate`).
- **Owns:** `services/core/app/decision/**`, `services/core/app/explanation/**`, `services/core/app/llm/**`, `services/core/tests/{decision,explanation,llm}/**`
- **R1 (2026-09-19):** the demo candidate set is the 4 core products (master spec §7), which gives 5 candidates for household A. Every candidate must say why it was or wasn't chosen, with evidence (§6.1). The logic below does not change with corpus size.

## 1. Purpose

Produce a **reproducible** `Recommendation` (RENEW / MODIFY-MIGRATE / PORT) from verified terms, quotes, household constraints and continuity reports. Then produce a short explanation that cannot invent numbers.

**Principles:**
- Hard constraints and preferences are never blended into one score.
- No overall "91/100" number.
- The LLM only writes prose.

## 2. Interfaces

### 2.1 LLM adapter (`llm/`)

```python
class LLMAdapter(Protocol):
    def generate_json(self, *, task: str, household_id: str | None, system: str, user: str, schema: dict, temperature: float = 0.0) -> dict
    def generate_text(self, *, task: str, household_id: str | None, system: str, user: str, max_tokens: int = 600, temperature: float = 0.2) -> str
def get_llm() -> LLMAdapter | None      # None when LLM_PROVIDER=none
```

- **Implementations:**
  - `GeminiAdapter` and `OpenAIAdapter`, using each provider's native JSON-schema structured output.
  - `FakeLLM` for tests: replays fixtures keyed by task and prompt hash.
- **Model** comes from `LLM_MODEL`. Check the provider docs for current model IDs when implementing; don't hard-code them.
- **Before every call**, if `household_id` is set, call `privacy.guard.assert_masked(household_id, system + user)`, which S01 provides. It raises if any vault raw value appears.
- **Every call** appends to `data/llm_log.jsonl`: `{at, task, provider, model, household_id, prompt_sha256, prompt_text, response_text, latency_ms}`. `data/` is gitignored and S12 scans it.
- **Retries:** 2 with backoff. Invalid JSON → one repair attempt, then raise `LLMUnavailable`. Callers must handle `LLMUnavailable` by falling back.

### 2.2 Decision

```python
def analyse(policy: PolicyRecord, household: Household, registry: CorpusRegistry, as_of: date,
            extra_evidence: list[Evidence] = []) -> Recommendation
def generate_candidates(...) -> list[Candidate]
def evaluate_constraints(candidate, household, registry) -> list[ConstraintEval]
def compare(current: Candidate, candidate: Candidate, household) -> list[DimensionDiff]
def material_issues(candidate: Candidate, household) -> list[str]
def decide(current: Candidate, candidates: list[Candidate], household) -> tuple[Action, str, list[ReasonItem], list[RuleTrace]]
```

`extra_evidence` carries documented answers that resolve an unknown. An unknown whose code has a matching `insurer_communication` evidence with `answer_structured.resolved=true` is removed, and its evidence is attached to the reasons. After R1, S11 voice calls do not produce this evidence (they only confirm with the household). Keep the mechanism: it is small, and a human-entered insurer answer can use it later.

### 2.3 Explanation

```python
def render(rec: Recommendation, llm: LLMAdapter | None) -> tuple[str, Literal["llm","template"]]
```

## 3. Candidate generation

Let `target_si = max(current base SI, min_sum_insured constraint if any)`.

| Action | Product | SI |
|---|---|---|
| `renew` | current product | current SI. Premium: the quote snapshot for (current product, persona, SI); else the schedule premium with `Unknown(QUOTE_MISSING)` ("last year's premium"). |
| `si_change` | current product | `target_si`, only if `target_si > current SI` |
| `migrate` | same `insurer_id`, different `product_family_id`, `status=on_offer` | `target_si` |
| `port` | different `insurer_id`, `status=on_offer` | `target_si` |

**Eligibility.** A candidate is `eligible=false` (and still shown, with reasons) if any of:
- `POLICY_TYPE_UNSUPPORTED`
- `TIER_A_UNVERIFIED`
- `QUOTE_MISSING` (does not apply to renew)
- `PRODUCT_NOT_ON_OFFER`
- `MATCH_VERSION_MISMATCH`: the current product matched only at family level. Renew stays eligible but confidence is capped at medium.

`persona_id` comes from `household.persona_id` (S00). If it is missing, every non-renew candidate is `QUOTE_MISSING`.

## 4. Hard constraints

| Kind | Evaluation | Evidence |
|---|---|---|
| `max_annual_premium` | `premium_paise ≤ amount_paise`. No premium → unknown. | quote evidence |
| `min_sum_insured` | base SI of the candidate ≥ amount. Bonus is not counted. | schedule/quote |
| `no_room_rent_cap` | pass if the room-rent band at candidate SI is `no_limit` or `any_room`; fail otherwise | terms evidence |
| `no_mandatory_copay_for_age_gte` | For each insured member aged ≥ age: the effective mandatory co-pay (§5.1) must be 0 | terms evidence |
| `preferred_hospital_cashless` | `registry.network_status(insurer, hospital, pincode)`. Missing → unknown. | network capture |

`unknown` is **not** a pass. A candidate with an unknown hard constraint cannot qualify, but the UI shows it as "needs check".

## 5. Comparison

### 5.1 Effective mandatory co-pay per member

Sum the `percent` of rules where `mandatory=True` and the trigger fires. **The age used for `entry_age_gte` depends on the action:**
- **renew:** the member's schedule `entry_age`.
- **migrate / port:** the member's **current age**. This is a conservative assumption; an `Unknown(ENTRY_AGE_BASIS_FOR_COPAY)` is added if that changes the result.

Triggers:
- `always`: always fires.
- `age_gte`: fires on current age.
- `outside_network`, `zone_mismatch`, `room_category`, `late_intimation`: **conditional**. They are not added to the effective percent, but are listed in the co-pay diff text. `room_category` rules also create material issue `MI-CONDITIONAL-COPAY`.

### 5.2 Dimensions

| Dimension | Ordering (better →) | Material when candidate is worse by… |
|---|---|---|
| premium | lower | > 10% increase, or breaches the max premium |
| effective_sum_insured | higher base SI (bonus shown but not compared; bonus transfer is unknown) | any decrease |
| room_rent | `no_limit` = `any_room` > `single_private_ac` > `twin_sharing` > numeric (`per_day_amount`, `percent_of_si × SI`, compared in paise/day) > `general_ward` | any |
| copay (per member) | lower effective % | any increase |
| deductible | lower mandatory deductible | any increase |
| ped_waiting_remaining (per declared member) | lower remaining months (from ContinuityReport) | any increase |
| specific_waiting_remaining (per member) | lower | any increase |
| restoration | unavailable < times=1 < times=n < unlimited; `from_second_claim` ranks one step below the same count | worse **to** unavailable |
| bonus | higher `percent_per_year × cap`; `regardless_of_claims` breaks ties | never (preference) |
| sublimits | fewer or looser caps in cataract / modern_treatment / joint_replacement | a new or lower cap in those categories |
| pre_post_hospitalisation | more days total | never |
| preferred_hospital_network | pass > unknown > fail | fail |
| continuity_risk | low > medium > high | worse by ≥1 level |

Each `DimensionDiff` has display strings formatted in core with Indian grouping (₹5,00,000), plus evidence ids. Anything missing makes the result `unknown`, which is never silently `same`.

### 5.3 Material issues (current and candidates)

- `MI-HARD-FAIL:<constraint_id>`
- `MI-MANDATORY-COPAY:<member_token>`
- `MI-CONDITIONAL-COPAY`
- `MI-ROOM-CAP`: room kind at SI in {per_day_amount, percent_of_si, twin_sharing, general_ward}
- `MI-SUBLIMIT:<category>`
- `MI-NO-RESTORATION`

For a candidate:
- `fixes_material_issues` = current issues ∖ candidate issues.
- `introduces_material_issues` = (candidate issues ∖ current issues) ∪ {`MI-WORSE:<dimension>` for material worse diffs}.

## 6. Decision rules (ordered; each appends a RuleTrace)

| rule_id | Rule |
|---|---|
| D-ISSUES | Compute the current candidate's material issues. |
| D-QUALIFY | A non-renew candidate **qualifies** iff: eligible ∧ every hard constraint is `pass` ∧ `fixes ≥ 1` ∧ `introduces = ∅` ∧ continuity risk ≠ high ∧ (for port) window ∈ {open, late_insurer_discretion}. |
| D-PRICE-ONLY-PORT | If the current policy has no issues: a port candidate with saving ≥ `port_min_saving_percent` **and** ≥ `port_min_saving_paise`, no worse diffs, and continuity risk **low** → PORT. *(Port risk is at least medium by S04, so this never fires. It exists to make the "we don't switch for price" rule explicit and visible in the trace.)* |
| D-RENEW-OK | If the current policy has no issues → RENEW. Reasons: `NO_MATERIAL_ISSUE`, `CONTINUITY_PRESERVED` (with months), plus best-alternative context ("cheapest alternative saves ₹X but introduces …"). |
| D-MODIFY | If any qualifying `si_change` or `migrate` exists → choose the min by (risk, count of unknowns resolvable_by=none, premium). The action is its action. |
| D-PORT | Else if any qualifying `port` exists → choose the min by (risk, unknowns, premium) → PORT. |
| D-RENEW-UNRESOLVED | Else → RENEW. Reasons: `UNRESOLVED_ISSUES` listing the current issues. Counter-risks list the nearest non-qualifying candidate and its blocking condition(s). |

**Reasons** come from templates with codes, for example:
- `FIXES_ROOM_CAP`
- `MEETS_MIN_SI`
- `KEEPS_MORATORIUM` ("84 months served; moratorium complete")
- `RESETS_ON_ENHANCED_PORTION`
- `NO_UNDERWRITING_ON_EXISTING_COVER`
- `PREMIUM_DELTA`

**Counter-risks:** introduced non-material worse diffs, resets and unresolved unknowns.

### 6.1 Verdict reasons for every candidate (R1: provenance)

After `decide`, fill `Candidate.verdict_reasons` for **every** candidate, deterministically. The UI shows these as "Why this" or "Why not this" on each option card.

| Candidate | verdict_reasons |
|---|---|
| chosen | the same ReasonItems as `Recommendation.reasons` |
| qualifying, not chosen | `LOST_TIEBREAK:<risk\|unknowns\|premium>`: the first tiebreak key where it lost, with both values in the text ("continuity risk medium vs low for Super Star") |
| eligible, not qualifying | one item per failed D-QUALIFY clause: `FAILS_HARD_CONSTRAINT:<constraint_id>`, `INTRODUCES:<issue>`, `FIXES_NOTHING`, `CONTINUITY_RISK_HIGH`, `PORT_WINDOW_CLOSED` |
| ineligible | one `INELIGIBLE:<reason>` per `ineligible_reasons` entry |
| current `renew`, when not chosen | `CURRENT_ISSUES`, listing each material issue |

- **Evidence is mandatory.** Each item carries the `evidence_ids` of the fact behind it: the constraint eval, the diff's two sides, the continuity item, the quote, or the rule (rule reasons use the RuleTrace's rule evidence with `rule_id` and citation).
- If no evidence can be attached, the item's code gets the suffix `:NO_EVIDENCE`. The UI shows it with a visible warning, and test 11 fails on the hero path.
- Text comes from templates, never from the LLM.

**Confidence:**
- `low` if the chosen candidate has any `FIELD_UNVERIFIED:*` or `QUOTE_MISSING`, or ≥3 unknowns resolvable by insurer_call or user_input.
- else `medium` if it has 1–2 resolvable unknowns, any constraint `unknown`, `TARGET_UNDERWRITING`, or `MATCH_VERSION_MISMATCH`.
- else `high`.

**`inputs_hash`** = sha256 of the canonical JSON of:
- policy id and version
- household constraints and preferences
- `[(product_id, sha256(terms.verified.json))]` for all candidates
- quote ids
- as_of
- `extra_evidence` ids

## 7. Explanation

- **Template** (always available): a deterministic paragraph built from the action, top 3 reasons, top counter-risk, unknown count and confidence.
- **LLM:**
  - Input: a reduced JSON (action, product names, reasons, counter-risks, unknown descriptions, key diffs' display strings, confidence). No tokens beyond `MEMBER_nn`.
  - System prompt: plain English, ≤ 150 words, no advice beyond the data, never "guaranteed", no medical statements, refer to members as "your father/mother" using relationships from the JSON.
- **Validator** (`explanation/validate.py`). The explanation is rejected and the template used if any of:
  1. Money: every `₹…`, `Rs…`, `lakh`, `L` amount in the text parses to paise, which must equal a value in the allowed set (every `*_paise` in the input and every display string's parsed amounts).
  2. Percentages, months, days and years: each must appear in the allowed numeric set.
  3. Product and insurer names must be in the candidate set.
  4. Forbidden terms: `guarantee`, `definitely`, `will be approved`, `100% safe`, `diagnos`, `medical advice`.
  5. More than 180 words.

## 8. Acceptance tests

1. **corpus_min scenario** (current `test-legacy` with room cap + age co-pay; `test-flagship` same insurer, any room; `test-other` other insurer, no limit, cheaper):
   - with hard constraints `min_sum_insured` 10L **and** `no_room_rent_cap`, and continuity from G3/G4 → **action migrate** to test-flagship, trace includes D-MODIFY, confidence medium. The `si_change` of test-legacy fails `no_room_rent_cap`.
2. Same inputs, but `test-flagship` quote missing → **port** to test-other (window open), confidence medium.
3. Same, but as_of 12 days before renewal (window closed) → **renew** with `UNRESOLVED_ISSUES`, and counter-risk naming the port window.
4. A current policy with no issues, and `test-other` 30% cheaper → **renew**; D-PRICE-ONLY-PORT evaluated and not fired (risk medium); the reason mentions the saving and why it doesn't justify switching.
5. A candidate with a ReAssure-3.0-style room_category co-pay → introduces `MI-CONDITIONAL-COPAY` → does not qualify.
6. **Reproducibility:** `analyse` run twice → identical Recommendation except ids and timestamps; same `inputs_hash`.
7. **Verification resolution:** `extra_evidence` resolving `BONUS_TRANSFER_TERMS` → the unknown is removed and confidence rises from medium to high (when that was the only resolvable unknown).
8. **Validator:**
   - "saves ₹3,200 a year" where ₹3,200 is not in the input → rejected.
   - "₹5 lakh" where 50,000,000 paise is in the input → accepted.
   - "guaranteed" → rejected.
9. `LLM_PROVIDER=none` → template explanation, and the full flow still passes.
10. The LLM guard raises if a prompt contains a vault raw value (test double vault).
11. **Verdict reasons:** in scenario 1, every candidate has at least one verdict reason, every verdict reason has at least one evidence id, and none ends in `:NO_EVIDENCE`. The not-chosen port candidate's reasons name the clause it failed or the tiebreak it lost.

## 9. Do not build

- Weighted scores or ML ranking.
- Premium estimation for missing quotes.
- Rider recommendations.
- Chat UI.
- Medical reasoning about declared conditions beyond their category.
