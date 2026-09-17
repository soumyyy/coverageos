# S03: Schedule extraction, reconstruction, Insurance Memory

- **Wave:** 2. Unit work can start in Wave 1 against the S00 fixtures and `corpus_min`.
- **Depends on:** S00. Integration needs S01 (`MaskedDocument`), S02 (`CorpusRegistry`), the S05 LLM adapter and S08 persistence.
- **Owns:** `services/core/app/extraction/**`, `services/core/app/memory/**`, `services/core/tests/{extraction,memory}/**`

## 1. Purpose

Turn a `MaskedDocument` into a `PolicySchedule` with evidence. Match it to the corpus, then build or refresh the household's **Insurance Memory**:
- `Household`
- `PolicyRecord` with `resolved_terms`
- a per-member `MemberContinuityLedger`

Also apply execution results after payment.

## 2. Public interface

```python
# extraction/schedule.py
def extract_schedule(masked: MaskedDocument, llm: LLMAdapter | None) -> PolicySchedule
# extraction/deterministic.py
def parse_money_paise(s: str) -> int | None         # "₹ 5,00,000", "Rs. 24,850.00", "5 Lakh", "5L"
def parse_date(s: str) -> str | None                 # dd/mm/yyyy, dd-Mon-yyyy, "01st Nov 2025"
def find_uins(text: str) -> list[str]                # regex from S02
# memory/reconstruct.py
def reconstruct(household_id: str, schedule: PolicySchedule, registry: CorpusRegistry, repo: MemoryRepo) -> PolicyRecord
def apply_confirmations(policy_id: str, confirmations: dict[str, Any], repo: MemoryRepo) -> PolicyRecord   # user-confirmed fields → Evidence(source_type=user_input)
def apply_execution(approval: ApprovalSnapshot, final: FinalTerms, receipt: Receipt, repo: MemoryRepo) -> PolicyRecord
# memory/repo.py  (interface; S08 implements with SQLAlchemy — S03 ships an in-memory implementation for tests)
class MemoryRepo(Protocol): get_household, save_household, get_policy, save_policy_version, list_policies, save_evidence, get_evidence
```

## 3. Extraction behaviour

1. **Deterministic pass first**, over the masked text.
   - UIN regex.
   - Label-anchored money and date parsers: Sum Insured, Cumulative/Loyalty/No Claim Bonus, Premium (total incl. GST, or base + GST lines), Period of Insurance From/To, First Inception/Date of First Enrolment/Continuous Coverage Since, Policy Type (Floater/Individual), Zone.
   - The member table: token, relationship, age, sex, "Insured since", "PED declared".
   - Each hit creates an `Evidence(method=deterministic_parser, confidence=0.95, excerpt=<masked line>, excerpt_verified=True)`.
2. **LLM pass** fills only the fields still `unknown`, plus `previous_policies`, `claims`, `opted_covers` and `declared_conditions`.
   - Input: masked pages only.
   - Output: the JSON schema per field, with a verbatim excerpt.
   - Excerpts are verified against the masked page text with the S02 matcher. Unverified excerpts cap confidence at 0.4.
3. **Declared conditions** are normalised to a closed vocabulary: `hypertension, diabetes, thyroid, asthma, cardiac, other`. Free text beyond the category is dropped.
4. `needs_confirmation` lists every field with `status=unknown` or `confidence < 0.85`, and every Tier-A-relevant schedule field: `sum_insured_paise`, `premium_paise`, `period_end`, `first_enrolled`, `members[*].declared_conditions`.
5. **With no LLM** (`llm=None`), the deterministic output is returned. Anything missing goes to `needs_confirmation`, and the demo still works through user confirmation.

## 4. Reconstruction behaviour

1. **Match.** `registry.match(uin, insurer_name, product_name)` sets `match_status`.
   - If `unmatched`, a PolicyRecord is created with empty `resolved_terms` (all `unknown`). The UI says "product not in our library"; analysis runs with unknowns.
2. **resolved_terms:**
   - Start from the verified corpus terms.
   - Apply schedule options: a voluntary co-pay adds `CopayRule(trigger=optional_opted, mandatory=True)`; a deductible sets the chosen amount; opted covers are noted.
   - Evaluate SI-banded room rent at the schedule's SI and keep the matching band first.
   - Zone comes from the corpus zone map for `city`.
3. **renewal_date** = `period_end + 1 day`.
4. **Ledgers** (per insured member):
   - `continuous_since` = the member's `member_since`, else `first_enrolled`, else the earliest `previous_policies.period_start` that chains without gaps longer than 30 days, else `period_start`.
   - `tranches`:
     - If there is no SI history, one tranche for the current base SI since `continuous_since`, source `fresh`.
     - If previous policies show SI increases, one tranche per increase with `source=si_enhancement` and `since` = the start of the enhancing policy.
   - Cumulative bonus is **not** a tranche. It is stored on the schedule and handled by bonus rules.
   - `spells` come from `previous_policies` plus the current policy.
   - Gaps in the chain longer than 30 days (the grace period) reset `continuous_since` to after the gap and emit a reason evidence item (`agent_inference`, shown as inferred).
5. **Household.** Create it or merge into the existing household. Members come from schedule tokens. The manager defaults to the uploading user, who is asked in the UI. Constraints are empty until the user sets them.
6. **Versioning.** Each save creates `PolicyRecord.version+1`. The old version is marked `superseded`; nothing is deleted.
7. **apply_execution:**
   - Create a new PolicyRecord from `final.terms`: product/UIN, SI, premium, period starting `final.terms.period_start` for 1 year.
   - `schedule.previous_policies` gets the old policy with move_type = action (`renewal|migration|portability|si_enhancement`).
   - Ledgers are recomputed through the S04 `apply_action_to_ledgers()`, the same logic as the continuity report, so memory and report can never diverge.
   - The new renewal date is set.
   - Evidence: `Receipt` → `Evidence(source_type=simulated_insurer or external_quote)`.

## 5. Acceptance tests

1. **Household A text schedule** (masked fixture):
   - Deterministic pass alone extracts UIN, SI 5,00,000 → 50,000,000 paise, period, first enrolled, 3 members with ages.
   - `needs_confirmation` contains `members[MEMBER_02].declared_conditions` if it isn't in the table.
2. Money parser: `"₹ 5,00,000"`, `"Rs.5 Lakh"`, `"500000.00"`, `"5L"` → 50,000,000. `"24,850.50"` → 2,485,050.
3. Reconstruct household A against `fixtures/corpus_min` (`test-legacy`) → `exact`, renewal_date 2026-11-01, ledger continuous_since 2019-11-01, one tranche of 5L.
4. A previous-policy chain with a 45-day gap → continuous_since resets after the gap, with an inferred evidence item.
5. `apply_confirmations` sets `verified_by_human` and `source_type=user_input`, and removes the field from `needs_confirmation`.
6. `apply_execution` for a migrate to 10L → new version; the old one is superseded; the ledger has 2 tranches (5L since 2019-11-01, 5L since 2026-11-01).
7. **No LLM call contains raw PII.** The LLM adapter test double asserts that inputs contain no vault raw values.

## 6. Do not build

- Parsing the full policy wording from user uploads. Wording comes from the corpus.
- Claims processing.
- Editing disclosures. Declared conditions can be confirmed but never changed by the agent.
