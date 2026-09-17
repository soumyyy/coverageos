# S04: Continuity engine (deterministic)

- **Wave:** 1
- **Depends on:** S00 only. Ledgers and terms come in as contract objects.
- **Owns:** `services/core/app/continuity/**`, `services/core/tests/continuity/**`

## 1. Purpose

Answer **what survives, what resets and what remains uncertain** for a proposed action. The answer comes from rules encoded as data with IRDAI citations. **No LLM** anywhere in this package.

## 2. Public interface

```python
def evaluate(policy: PolicyRecord, action: Action, target: ProductVersion, target_sum_insured_paise: int, as_of: date) -> ContinuityReport
def apply_action_to_ledgers(ledgers: list[MemberContinuityLedger], action: Action, target_sum_insured_paise: int, effective: date,
                            insurer_name: str | None = None, product_uin: str | None = None, broken: bool = False) -> list[MemberContinuityLedger]
RULES: dict[str, Rule]   # Rule(rule_id, citation, description, source_doc) — rendered in UI "why" popovers
```

For `renew`, `target` is the current product. For `si_change`, it is the current product at a different SI.

## 3. Definitions

- `renewal_date` = `policy.renewal_date`. All "after action" states are evaluated **at renewal_date**, on the assumption that the action takes effect at renewal.
- `months_between(a, b)` = the number of whole calendar months from a to b. For example, 2019-11-01 → 2026-11-01 = 84, and 2024-03-15 → 2024-04-14 = 0.
- `days_to_renewal` = `(renewal_date - as_of).days`. It can be negative.
- `grace_days` = 30 (15 if the premium is monthly; V1 assumes annual).
- For a member with no declared conditions, the PED `required_months` = 0.
- Target waiting values come from the target's `resolved_terms` Tier A. If a value is `unknown`, set `required_months = 36` (the regulatory max, a conservative assumption) and add the unknown `FIELD_UNVERIFIED:<field>`.

## 4. Rules

Encode these in `continuity/rules.py`. Each rule appends a `RuleTrace` when it fires.

| rule_id | Citation | Logic |
|---|---|---|
| R-GRACE | REG 2024 Sch III 1.3; MC-H 2024 Ch I 8(b) | If `days_to_renewal < -grace_days` → continuity broken: every credit reset for every member and tranche, `risk=high`, window `closed`. If `-grace_days ≤ days_to_renewal < 0` → credits carried, `Unknown(COVER_DURING_GRACE, resolvable_by=none)`, and risk at least medium. |
| R-RENEW-CARRY | REG 2024 9.1–9.3 | For `renew`: carry all credits; tranches unchanged. |
| R-SI-ENH | REG 2024 Sch III 8; MC-PPI 2024 Sch D row 12 | If `target_sum_insured > sum(tranches)`: add a tranche for the difference, `since=renewal_date`, source `si_enhancement`, served 0. Emit `Reset`s for `moratorium` (all insured members), `specific_waiting` (all) and `ped_waiting` (members with declared conditions), each with `portion_paise` = the difference. |
| R-SI-ENH-UW | REG 2024 9.5; MC-H 10(c) | If an enhancement exists → `Unknown(ENHANCEMENT_UNDERWRITING, resolvable_by=none)`. |
| R-SI-DEC | REG 2024 Sch III 1.4/1.5 (credits to extent of SI) | If `target_sum_insured < sum(tranches)`: trim tranches **newest first** until the sum equals the target. Emit `Reset(sum_insured, portion)`. |
| R-MIG-CARRY | MC-H 2024 Ch I 11; REG Sch III 1.4 | For `migrate`: carry `ped_waiting, specific_waiting, moratorium, sum_insured, bonus` up to the previous SI. Emit `Unknown(BONUS_TRANSFER_TERMS, resolvable_by=insurer_call)`. |
| R-MIG-UW | REG 2024 Sch III 10.1 | For `migrate`, if any member has `continuous_months < 36` → `Unknown(TARGET_UNDERWRITING, member, resolvable_by=none)`. |
| R-PORT-WINDOW | MC-PPI 2024 Ch VI 24.2 | For `port`, `days_to_renewal`: 30–60 → `open`; 15–29 → `late_insurer_discretion`, plus `Unknown(LATE_PORT_ACCEPTANCE)`; >60 → `before_window`; <15 → `closed`. Other actions → `not_applicable`. |
| R-PORT-WHOLE | MC-PPI 24.2 | For `port`: the report covers all insured members. S05 marks targets that can't cover the composition as ineligible. |
| R-PORT-CARRY | MC-PPI 24.6; MC-H Ch I 12(d) | For `port`: carry `ped_waiting, specific_waiting, moratorium, sum_insured, bonus` up to the previous SI. Emit `Unknown(BONUS_TRANSFER_TERMS, resolvable_by=insurer_call)`. |
| R-PORT-UW | REG 2024 Sch III 10.2 | For `port`: always `Unknown(TARGET_UNDERWRITING, resolvable_by=none)`. |
| R-MORATORIUM-60 | REG 2024 Sch III 8; MC-H 13 | Per tranche: `moratorium_complete = served ≥ 60`. |
| R-WAIT-CREDIT | REG Sch III 1.4, 1.5, 7; 1.7 | Per carried tranche: `served = months_between(tranche.since, renewal_date)`, `remaining = max(0, required - served)`. For an enhanced tranche, served = 0. |
| R-WAIT-MAX | REG Sch III 7, 1.7 | If a target PED or specific wait is over 36 → `Unknown(TERMS_EXCEED_REGULATORY_MAX:<field>)`. This is a data-quality flag. |
| R-INITIAL-WAIT | MC-PPI Sch D (CIS "not applicable in case of continuous renewal") | Carried tranches: the initial wait is not reapplied; `initial_waiting` goes in `credits_carried` for renew/migrate/port with continuity intact. |

## 5. Risk level (deterministic; first match wins)

1. `high` if any of the following hold:
   - R-GRACE broke continuity;
   - `port` with window `closed`;
   - `port` where a member with declared conditions has a carried tranche with `moratorium_complete=false`.
2. `medium` if any of the following hold:
   - `port` (baseline);
   - any `TARGET_UNDERWRITING` or `ENHANCEMENT_UNDERWRITING` where some member has declared conditions;
   - `COVER_DURING_GRACE`;
   - `LATE_PORT_ACCEPTANCE`.
3. `low` otherwise.

## 6. Golden cases (`tests/continuity/golden/*.json`; exact equality on the report, excluding trace timestamps)

Base: household A. Renewal 2026-11-01. Continuous since 2019-11-01, so 84 months at renewal. MEMBER_02 declared hypertension. Current SI 5L. Target waits PED 36 / specific 24 unless stated.

| # | action / target / SI / as_of | Expected (key assertions) |
|---|---|---|
| G1 | renew / current / 5L / 2026-09-25 | risk low; window n/a; all tranches moratorium complete (84); no resets; unknowns [] |
| G2 | migrate / flagship / 5L / 2026-09-25 | carried incl. bonus; unknowns [BONUS_TRANSFER_TERMS]; risk low |
| G3 | migrate / flagship / 10L / 2026-09-25 | new 5L tranche since 2026-11-01; resets: moratorium×3, specific×3, ped×1 (MEMBER_02), each portion 5L; unknowns [BONUS_TRANSFER_TERMS, ENHANCEMENT_UNDERWRITING]; risk medium |
| G4 | port / other / 10L / 2026-09-25 | window open (37 days); resets as G3; unknowns ⊇ [TARGET_UNDERWRITING, BONUS_TRANSFER_TERMS, ENHANCEMENT_UNDERWRITING]; risk medium |
| G5 | port / other / 5L / 2026-10-20 | days 12 → closed; risk high |
| G6 | port / other / 5L / 2026-10-10 | days 22 → late_insurer_discretion; unknown LATE_PORT_ACCEPTANCE; risk medium |
| G7 | migrate / flagship / 5L / 2026-09-25, continuous_since 2025-03-01 (20 months) | unknown TARGET_UNDERWRITING; MEMBER_02 PED remaining 16; risk medium |
| G8 | renew / current / 5L / 2026-11-15 | grace; unknown COVER_DURING_GRACE; risk medium |
| G9 | renew / current / 5L / 2026-12-05 | broken; all credits reset; risk high |
| G10 | port / other / 5L / 2026-09-25, continuous_since 2023-07-01 (40 months) | MEMBER_02 moratorium incomplete (40) and declared → risk high |
| G11 | port / other (PED 24) / 5L / 2026-09-25, continuous_since 2025-03-01 | MEMBER_02 PED required 24, served 20, remaining 4 |
| G12 | si_change / current / 3L / 2026-09-25 | reset sum_insured portion 2L; risk low |
| G13 | migrate / target with ped_waiting unknown | required 36 assumed; unknown FIELD_UNVERIFIED:ped_waiting_months |

Also required:
- A property test (Hypothesis): `remaining_months` is never negative, and `sum(tranches) == target_sum_insured` after the action.
- `apply_action_to_ledgers(...)` produces tranches consistent with `evaluate(...).members`.

## 7. Do not build

- Premium maths.
- Claims.
- Underwriting predictions: underwriting outcome is always an unknown.
- Insurer-specific bonus transfer logic.
- Any LLM use.

## 8. Flags

The senior-citizen premium-hike rule (60+, over 10%/yr needs IRDAI consultation) is **not** a continuity rule and has no verified primary source. S05 may show it only as an informational audit flag, citing the circular with "unverified primary" until checked.
