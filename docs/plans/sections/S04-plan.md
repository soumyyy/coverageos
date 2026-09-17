# S04: Continuity Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pure, deterministic engine that says what continuity **survives, resets and stays uncertain** for renew / si_change / migrate / port, with every rule citing its IRDAI source.

**Architecture:** Three small modules:
- `dates.py`: calendar maths.
- `rules.py`: rule registry, constants and citations.
- `engine.py`: `evaluate` and `apply_action_to_ledgers`.

The engine first rebases each member ledger onto the target sum insured, then derives tranche states, resets, unknowns and risk. Golden cases are asserted explicitly and also snapshotted to JSON to catch regressions.

**Tech Stack:** Python 3.12, Pydantic v2 contracts from S00, pytest, Hypothesis.

**Spec:** `docs/specs/sections/S04-continuity-engine.md` (rules table §4, risk §5, golden cases §6). Regulatory sources: `docs/research/2026-09-17-external-facts.md` §3.

## Global Constraints

- No LLM, network, DB or clock access inside `app/continuity`. `as_of` is always a parameter.
- Import contracts only from `app.contracts.*`. Do not redefine models.
- Money in paise, dates as `datetime.date` internally and ISO strings in contracts.
- Every rule that fires appends a `RuleTrace` with its `rule_id` and citation from `RULES`.
- Output lists are deterministic: `credits_carried` is sorted, members follow the input ledger order, and unknowns follow rule evaluation order.

## File map

```
services/core/app/continuity/__init__.py      exports evaluate, apply_action_to_ledgers, RULES
services/core/app/continuity/dates.py
services/core/app/continuity/rules.py
services/core/app/continuity/engine.py
services/core/tests/continuity/__init__.py
services/core/tests/continuity/test_dates.py
services/core/tests/continuity/helpers.py
services/core/tests/continuity/test_golden.py
services/core/tests/continuity/golden/G*.json   (snapshots, generated then reviewed)
services/core/tests/continuity/test_properties.py
```

**Prerequisite:** S00 merged (M0). Uses `app.contracts.builders.policy_record_a`, `product`, `known`, `lakh`.

---

### Task S04.1: Date maths and rule registry

**Files:**
- Create: `services/core/app/continuity/__init__.py`, `dates.py`, `rules.py`
- Test: `services/core/tests/continuity/__init__.py` (empty), `services/core/tests/continuity/test_dates.py`

**Interfaces:**
- Produces:
  - `months_between(a: date, b: date) -> int`: whole calendar months; negative if `b < a`.
  - `parse(d: str) -> date`.
  - `Rule(rule_id, citation, description)` frozen dataclass and `RULES: dict[str, Rule]`.
  - Constants: `GRACE_DAYS=30`, `MORATORIUM_MONTHS=60`, `MAX_WAIT_MONTHS=36`, `PORT_WINDOW_MIN_DAYS=30`, `PORT_WINDOW_MAX_DAYS=60`, `PORT_LATE_MIN_DAYS=15`, `MIGRATION_UW_MONTHS=36`.

- [ ] **Step 1: Write the failing tests**

```python
from datetime import date
from app.continuity.dates import months_between, parse
from app.continuity.rules import RULES

def test_months_between_whole_months():
    assert months_between(date(2019, 11, 1), date(2026, 11, 1)) == 84
    assert months_between(date(2024, 3, 15), date(2024, 4, 14)) == 0
    assert months_between(date(2024, 3, 15), date(2024, 4, 15)) == 1
    assert months_between(date(2025, 3, 1), date(2026, 11, 1)) == 20
    assert months_between(date(2023, 7, 1), date(2026, 11, 1)) == 40

def test_months_between_negative_and_zero():
    assert months_between(date(2026, 11, 1), date(2026, 11, 1)) == 0
    assert months_between(date(2026, 11, 1), date(2026, 10, 1)) == -1

def test_parse():
    assert parse("2026-11-01") == date(2026, 11, 1)

def test_rules_have_citations():
    expected = {"R-GRACE", "R-RENEW-CARRY", "R-SI-ENH", "R-SI-ENH-UW", "R-SI-DEC", "R-MIG-CARRY", "R-MIG-UW",
                "R-PORT-WINDOW", "R-PORT-WHOLE", "R-PORT-CARRY", "R-PORT-UW", "R-MORATORIUM-60", "R-WAIT-CREDIT",
                "R-WAIT-MAX", "R-INITIAL-WAIT", "R-RISK"}
    assert expected == set(RULES)
    assert all(r.citation for r in RULES.values())
```

Run: `cd services/core && uv run pytest tests/continuity/test_dates.py -v`
Expected: FAIL (ModuleNotFoundError).

- [ ] **Step 2: Implement**

`app/continuity/dates.py`:
```python
from datetime import date

def parse(d: str) -> date:
    return date.fromisoformat(d)

def months_between(a: date, b: date) -> int:
    """Whole calendar months from a to b. 2024-03-15 -> 2024-04-14 is 0; negative when b < a."""
    if b < a:
        return -months_between(b, a)
    months = (b.year - a.year) * 12 + (b.month - a.month)
    if b.day < a.day:
        months -= 1
    return months
```

`app/continuity/rules.py`:
```python
from dataclasses import dataclass

GRACE_DAYS = 30
MORATORIUM_MONTHS = 60
MAX_WAIT_MONTHS = 36
PORT_WINDOW_MIN_DAYS = 30
PORT_WINDOW_MAX_DAYS = 60
PORT_LATE_MIN_DAYS = 15
MIGRATION_UW_MONTHS = 36

@dataclass(frozen=True)
class Rule:
    rule_id: str
    citation: str
    description: str

_R = [
    Rule("R-GRACE", "IRDAI (Insurance Products) Regulations 2024 Sch III 1.3; Master Circular Health 2024 Ch I 8(b)",
         "Renewal within the 30-day grace period preserves continuity; beyond it continuity breaks."),
    Rule("R-RENEW-CARRY", "IRDAI (Insurance Products) Regulations 2024 Sch III 9.1-9.3",
         "Renewal cannot be denied on claims grounds and carries all accrued credits."),
    Rule("R-SI-ENH", "IRDAI (Insurance Products) Regulations 2024 Sch III 8; Master Circular PPI 2024 Schedule D row 12",
         "Waiting periods and moratorium restart only for the enhanced portion of sum insured."),
    Rule("R-SI-ENH-UW", "IRDAI (Insurance Products) Regulations 2024 Sch III 9.5; Master Circular Health 2024 Ch I 10(c)",
         "Insurer may underwrite the enhanced sum insured only."),
    Rule("R-SI-DEC", "IRDAI (Insurance Products) Regulations 2024 Sch III 1.4-1.5",
         "Credits apply to the extent of the sum insured; a decrease drops the newest tranches first."),
    Rule("R-MIG-CARRY", "Master Circular Health 2024 Ch I 11; IRDAI (Insurance Products) Regulations 2024 Sch III 1.4",
         "Migration carries sum insured, bonus, specific and PED waiting credits and moratorium up to the previous sum insured."),
    Rule("R-MIG-UW", "IRDAI (Insurance Products) Regulations 2024 Sch III 10.1",
         "Migration may be underwritten if the person has not been continuously covered for 36 months."),
    Rule("R-PORT-WINDOW", "Master Circular Protection of Policyholders' Interests 2024 Ch VI 24.2",
         "Portability request at least 30 and not earlier than 60 days before renewal; insurer may accept up to 15 days before."),
    Rule("R-PORT-WHOLE", "Master Circular Protection of Policyholders' Interests 2024 Ch VI 24.2",
         "Portability applies to the whole policy including all family members."),
    Rule("R-PORT-CARRY", "Master Circular Protection of Policyholders' Interests 2024 Ch VI 24.6; Master Circular Health 2024 Ch I 12(d)",
         "Porting carries sum insured, no claim bonus, specific and PED waiting credits and moratorium up to the previous sum insured."),
    Rule("R-PORT-UW", "IRDAI (Insurance Products) Regulations 2024 Sch III 10.2",
         "Portability is subject to the acquiring insurer's board-approved underwriting policy."),
    Rule("R-MORATORIUM-60", "IRDAI (Insurance Products) Regulations 2024 Sch III 8; Master Circular Health 2024 Ch I 13",
         "After 60 continuous months no claim can be contested for non-disclosure except established fraud."),
    Rule("R-WAIT-CREDIT", "IRDAI (Insurance Products) Regulations 2024 Sch III 1.4, 1.5, 1.7, 7",
         "Months already served count against the target product's waiting periods."),
    Rule("R-WAIT-MAX", "IRDAI (Insurance Products) Regulations 2024 Sch III 7, 1.7",
         "PED and specific waiting periods may not exceed 36 months."),
    Rule("R-INITIAL-WAIT", "Master Circular Protection of Policyholders' Interests 2024 Schedule D (CIS)",
         "Initial waiting period does not apply on continuous renewal."),
    Rule("R-RISK", "CoverageOS continuity risk policy (docs/specs/sections/S04-continuity-engine.md §5)",
         "Deterministic risk level from continuity outcome."),
]
RULES: dict[str, Rule] = {r.rule_id: r for r in _R}
```

`app/continuity/__init__.py`:
```python
from app.continuity.rules import RULES

__all__ = ["RULES"]
```

Run: `uv run pytest tests/continuity/test_dates.py -v`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add services/core/app/continuity services/core/tests/continuity
git commit -m "feat(S04): calendar month maths and cited continuity rule registry"
```

---

### Task S04.2: Test helpers and golden harness (renew baseline G1)

**Files:**
- Create: `services/core/app/continuity/engine.py` (first version), `services/core/tests/continuity/helpers.py`, `services/core/tests/continuity/test_golden.py`
- Modify: `services/core/app/continuity/__init__.py`

**Interfaces:**
- Consumes: `builders.policy_record_a(product_id, continuous_since)`, `builders.product(kind)`, `builders.known`, `lakh`.
- Produces:
  - `evaluate(policy: PolicyRecord, action: Action, target: ProductVersion, target_sum_insured_paise: int, as_of: date) -> ContinuityReport`
  - `apply_action_to_ledgers(ledgers, action, target_sum_insured_paise, effective, insurer_name=None, product_uin=None, broken=False) -> list[MemberContinuityLedger]`
  - Test helpers `run(case_id)` and `member(report, token)`.

- [ ] **Step 1: Helpers**

`tests/continuity/helpers.py`:
```python
import json
import os
from datetime import date
from pathlib import Path
from app.contracts import builders
from app.contracts.common import Fact, FactStatus, lakh
from app.contracts.continuity import Action, ContinuityReport
from app.continuity.engine import evaluate

GOLDEN = Path(__file__).parent / "golden"

def target(kind: str, ped_months: int | None = 36, ped_unknown: bool = False):
    p = builders.product(kind)
    if ped_unknown:
        terms = p.terms.model_copy(update={"ped_waiting_months": Fact(status=FactStatus.unknown)})
    else:
        terms = p.terms.model_copy(update={"ped_waiting_months": builders.known(ped_months)})
    return p.model_copy(update={"terms": terms})

def run(action: Action, kind: str, si_lakh: float, as_of: str, continuous_since: str = "2019-11-01",
        ped_months: int = 36, ped_unknown: bool = False) -> ContinuityReport:
    policy = builders.policy_record_a(product_id="test-legacy", continuous_since=continuous_since)
    return evaluate(policy, action, target(kind, ped_months, ped_unknown), lakh(si_lakh), date.fromisoformat(as_of))

def member(report: ContinuityReport, token: str):
    return next(m for m in report.members if m.member_token == token)

def codes(report: ContinuityReport) -> list[str]:
    return [u.code for u in report.unknowns]

def check_snapshot(case_id: str, report: ContinuityReport) -> None:
    path = GOLDEN / f"{case_id}.json"
    data = report.model_dump(mode="json")
    if os.environ.get("UPDATE_GOLDEN") == "1" or not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
        if os.environ.get("UPDATE_GOLDEN") != "1":
            raise AssertionError(f"snapshot {path.name} created; review it and re-run")
    assert json.loads(path.read_text()) == data, f"golden {case_id} changed; if intended, re-run with UPDATE_GOLDEN=1 and review the diff"
```

- [ ] **Step 2: Write the failing G1 test**

`tests/continuity/test_golden.py`:
```python
from app.contracts.continuity import Action, CreditType, RiskLevel, WindowStatus
from tests.continuity.helpers import check_snapshot, codes, member, run

ALL_CREDITS = sorted(CreditType)

def test_g1_renew_in_term():
    r = run(Action.renew, "legacy", 5, "2026-09-25")
    assert r.days_to_renewal == 37
    assert r.portability_window == WindowStatus.not_applicable
    assert r.risk_level == RiskLevel.low
    assert r.resets == [] and r.unknowns == []
    assert r.credits_carried == ALL_CREDITS
    for token in ("MEMBER_01", "MEMBER_02", "MEMBER_03"):
        m = member(r, token)
        assert m.continuous_months == 84
        assert [t.moratorium_complete for t in m.tranches] == [True]
    assert member(r, "MEMBER_02").tranches[0].ped_wait.required_months == 36
    assert member(r, "MEMBER_01").tranches[0].ped_wait.required_months == 0
    check_snapshot("G1", r)
```

Run: `uv run pytest tests/continuity/test_golden.py -v`
Expected: FAIL (ImportError: `app.continuity.engine`).

- [ ] **Step 3: Implement the full engine**

The whole engine is written now. The following tasks add golden cases that exercise each rule branch and fix anything they expose.

`app/continuity/engine.py`:
```python
from datetime import date, timedelta
from app.contracts.common import Fact, FactStatus
from app.contracts.continuity import (
    Action, ContinuityReport, CreditType, MemberContinuity, Reset, RiskLevel, RuleTrace, TrancheState, Unknown, WaitState,
    WindowStatus,
)
from app.contracts.corpus import ProductVersion
from app.contracts.memory import InsurerSpell, MemberContinuityLedger, MoveType, PolicyRecord, SiTranche
from app.continuity.dates import months_between, parse
from app.continuity.rules import (
    GRACE_DAYS, MAX_WAIT_MONTHS, MIGRATION_UW_MONTHS, MORATORIUM_MONTHS, PORT_LATE_MIN_DAYS, PORT_WINDOW_MAX_DAYS,
    PORT_WINDOW_MIN_DAYS, RULES,
)

_MOVE = {Action.renew: MoveType.renewal, Action.si_change: MoveType.si_enhancement,
         Action.migrate: MoveType.migration, Action.port: MoveType.portability}

class _Ctx:
    def __init__(self) -> None:
        self.trace: list[RuleTrace] = []
        self.unknowns: list[Unknown] = []
        self.resets: list[Reset] = []

    def fire(self, rule_id: str, inputs: dict, output: dict) -> None:
        self.trace.append(RuleTrace(rule_id=rule_id, citation=RULES[rule_id].citation, inputs=inputs, output=output))

    def unknown(self, code: str, description: str, rule_id: str | None, resolvable_by: str, member_token: str | None = None) -> None:
        if not any(u.code == code and u.member_token == member_token for u in self.unknowns):
            self.unknowns.append(Unknown(code=code, description=description, rule_id=rule_id,
                                         resolvable_by=resolvable_by, member_token=member_token))

def _required_wait(fact: Fact, field: str, ctx: _Ctx) -> int:
    if fact.status != FactStatus.known or fact.value is None or not fact.verified_by_human:
        ctx.unknown(f"FIELD_UNVERIFIED:{field}", f"{field} not verified; assuming the regulatory maximum of 36 months",
                    None, "document")
        return MAX_WAIT_MONTHS
    value = int(fact.value)
    if value > MAX_WAIT_MONTHS:
        ctx.fire("R-WAIT-MAX", {"field": field, "value": value}, {"flag": True})
        ctx.unknown(f"TERMS_EXCEED_REGULATORY_MAX:{field}", f"{field}={value} exceeds 36 months", "R-WAIT-MAX", "document")
    return value

def _port_window(days: int) -> WindowStatus:
    if days > PORT_WINDOW_MAX_DAYS:
        return WindowStatus.before_window
    if days >= PORT_WINDOW_MIN_DAYS:
        return WindowStatus.open
    if days >= PORT_LATE_MIN_DAYS:
        return WindowStatus.late_insurer_discretion
    return WindowStatus.closed

def _rebase_tranches(tranches: list[SiTranche], target_si: int, effective: date) -> list[SiTranche]:
    ordered = sorted(tranches, key=lambda t: (t.since, t.amount_paise))
    total = sum(t.amount_paise for t in ordered)
    if target_si > total:
        return ordered + [SiTranche(amount_paise=target_si - total, since=effective.isoformat(), source=MoveType.si_enhancement)]
    remaining = target_si
    kept: list[SiTranche] = []
    for t in ordered:  # oldest first keeps the oldest credits; newest are trimmed
        if remaining <= 0:
            break
        amount = min(t.amount_paise, remaining)
        kept.append(t.model_copy(update={"amount_paise": amount}))
        remaining -= amount
    return kept

def apply_action_to_ledgers(ledgers: list[MemberContinuityLedger], action: Action, target_sum_insured_paise: int, effective: date,
                            insurer_name: str | None = None, product_uin: str | None = None,
                            broken: bool = False) -> list[MemberContinuityLedger]:
    out: list[MemberContinuityLedger] = []
    for ledger in ledgers:
        spells = [s.model_copy(update={"end": s.end or (effective - timedelta(days=1)).isoformat()}) for s in ledger.spells]
        last = ledger.spells[-1] if ledger.spells else None
        spells.append(InsurerSpell(insurer_name=insurer_name or (last.insurer_name if last else "unknown"),
                                   product_uin=product_uin if product_uin is not None else (last.product_uin if last else None),
                                   start=effective.isoformat(), end=None,
                                   move_type=MoveType.fresh if broken else _MOVE[action]))
        if broken:
            tranches = [SiTranche(amount_paise=target_sum_insured_paise, since=effective.isoformat(), source=MoveType.fresh)]
            since = effective.isoformat()
        else:
            tranches = _rebase_tranches(ledger.tranches, target_sum_insured_paise, effective)
            since = ledger.continuous_since
        out.append(ledger.model_copy(update={"tranches": tranches, "spells": spells, "continuous_since": since}))
    return out

def _risk(action: Action, broken: bool, in_grace: bool, window: WindowStatus, ctx: _Ctx,
          ledgers: list[MemberContinuityLedger], renewal: date) -> RiskLevel:
    declared_any = any(l.declared_conditions for l in ledgers)
    codes = {u.code for u in ctx.unknowns}
    level = RiskLevel.low
    if broken or (action == Action.port and window == WindowStatus.closed):
        level = RiskLevel.high
    elif action == Action.port and any(
        l.declared_conditions and any(t.source != MoveType.si_enhancement and months_between(parse(t.since), renewal) < MORATORIUM_MONTHS
                                      for t in l.tranches)
        for l in ledgers):
        level = RiskLevel.high
    elif (action == Action.port or in_grace or "LATE_PORT_ACCEPTANCE" in codes
          or (declared_any and codes & {"TARGET_UNDERWRITING", "ENHANCEMENT_UNDERWRITING"})):
        level = RiskLevel.medium
    ctx.fire("R-RISK", {"action": action.value, "broken": broken, "in_grace": in_grace, "window": window.value,
                        "unknowns": sorted(codes)}, {"risk_level": level.value})
    return level

def evaluate(policy: PolicyRecord, action: Action, target: ProductVersion, target_sum_insured_paise: int, as_of: date) -> ContinuityReport:
    ctx = _Ctx()
    renewal = parse(policy.renewal_date)
    days = (renewal - as_of).days
    ped_required = _required_wait(target.terms.ped_waiting_months, "ped_waiting_months", ctx)
    specific_required = _required_wait(target.terms.specific_waiting_months, "specific_waiting_months", ctx)

    broken = days < -GRACE_DAYS
    in_grace = -GRACE_DAYS <= days < 0
    if broken or in_grace:
        ctx.fire("R-GRACE", {"days_to_renewal": days}, {"broken": broken, "in_grace": in_grace})
    if in_grace:
        ctx.unknown("COVER_DURING_GRACE", "Cover during the grace period is not guaranteed for annual premiums", "R-GRACE", "none")

    window = WindowStatus.not_applicable
    if action == Action.port:
        window = _port_window(days)
        ctx.fire("R-PORT-WINDOW", {"days_to_renewal": days}, {"window": window.value})
        ctx.fire("R-PORT-WHOLE", {"members": [l.member_token for l in policy.ledgers]}, {"all_members_included": True})
        if window == WindowStatus.late_insurer_discretion:
            ctx.unknown("LATE_PORT_ACCEPTANCE", "Request is inside 30 days; acceptance is at the insurer's discretion", "R-PORT-WINDOW", "insurer_call")
    if broken:
        window = WindowStatus.closed

    current_total = {l.member_token: sum(t.amount_paise for t in l.tranches) for l in policy.ledgers}
    new_ledgers = apply_action_to_ledgers(policy.ledgers, action, target_sum_insured_paise, renewal,
                                          insurer_name=target.insurer_name, product_uin=target.uin, broken=broken)

    if broken:
        for l in policy.ledgers:
            for credit in sorted(CreditType):
                if credit == CreditType.ped_waiting and not l.declared_conditions:
                    continue
                ctx.resets.append(Reset(credit=credit, member_token=l.member_token, portion_paise=None,
                                        reason="Renewal after the grace period breaks continuity", rule_id="R-GRACE"))
        credits: list[CreditType] = []
    else:
        credits = sorted(CreditType)
        if action == Action.renew or action == Action.si_change:
            ctx.fire("R-RENEW-CARRY", {"action": action.value}, {"credits_carried": [c.value for c in credits]})
        elif action == Action.migrate:
            ctx.fire("R-MIG-CARRY", {"target": target.product_id}, {"credits_carried": [c.value for c in credits]})
            ctx.unknown("BONUS_TRANSFER_TERMS", "How the accumulated bonus transfers to the new product", "R-MIG-CARRY", "insurer_call")
            for l in policy.ledgers:
                months = months_between(parse(l.continuous_since), renewal)
                if months < MIGRATION_UW_MONTHS:
                    ctx.fire("R-MIG-UW", {"member_token": l.member_token, "continuous_months": months}, {"underwriting_possible": True})
                    ctx.unknown("TARGET_UNDERWRITING", "Insurer may underwrite this member on migration (under 36 months continuous)",
                                "R-MIG-UW", "none", l.member_token)
        elif action == Action.port:
            ctx.fire("R-PORT-CARRY", {"target": target.product_id}, {"credits_carried": [c.value for c in credits]})
            ctx.unknown("BONUS_TRANSFER_TERMS", "How the accumulated bonus transfers to the new insurer", "R-PORT-CARRY", "insurer_call")
            ctx.fire("R-PORT-UW", {"target": target.product_id}, {"underwriting_possible": True})
            ctx.unknown("TARGET_UNDERWRITING", "New insurer may underwrite the ported policy", "R-PORT-UW", "none")
        ctx.fire("R-INITIAL-WAIT", {"continuity": "intact"}, {"initial_waiting_reapplied": False})

        for l in policy.ledgers:
            diff = target_sum_insured_paise - current_total[l.member_token]
            if diff > 0:
                ctx.fire("R-SI-ENH", {"member_token": l.member_token, "enhanced_paise": diff}, {"fresh_since": renewal.isoformat()})
                resets = [CreditType.moratorium, CreditType.specific_waiting] + ([CreditType.ped_waiting] if l.declared_conditions else [])
                for credit in resets:
                    ctx.resets.append(Reset(credit=credit, member_token=l.member_token, portion_paise=diff,
                                            reason="Enhanced sum insured starts fresh", rule_id="R-SI-ENH"))
            elif diff < 0:
                ctx.fire("R-SI-DEC", {"member_token": l.member_token, "reduced_paise": -diff}, {"trimmed": "newest_first"})
                ctx.resets.append(Reset(credit=CreditType.sum_insured, member_token=l.member_token, portion_paise=-diff,
                                        reason="Sum insured reduced; newest cover dropped", rule_id="R-SI-DEC"))
        if any(target_sum_insured_paise > v for v in current_total.values()):
            ctx.fire("R-SI-ENH-UW", {"target_sum_insured_paise": target_sum_insured_paise}, {"underwriting_on_enhancement": True})
            ctx.unknown("ENHANCEMENT_UNDERWRITING", "Insurer may underwrite the enhanced portion", "R-SI-ENH-UW", "none")

    members: list[MemberContinuity] = []
    for l in new_ledgers:
        declared = bool(l.declared_conditions)
        states: list[TrancheState] = []
        for t in l.tranches:
            served = max(0, months_between(parse(t.since), renewal))
            ped_req = ped_required if declared else 0
            states.append(TrancheState(
                amount_paise=t.amount_paise, since=t.since,
                moratorium_months_served=served, moratorium_complete=served >= MORATORIUM_MONTHS,
                ped_wait=WaitState(required_months=ped_req, served_months=served, remaining_months=max(0, ped_req - served)),
                specific_wait=WaitState(required_months=specific_required, served_months=served,
                                        remaining_months=max(0, specific_required - served)),
            ))
        members.append(MemberContinuity(member_token=l.member_token,
                                        continuous_months=max(0, months_between(parse(l.continuous_since), renewal)),
                                        tranches=states))
    ctx.fire("R-MORATORIUM-60", {"threshold_months": MORATORIUM_MONTHS}, {"evaluated_members": len(members)})
    ctx.fire("R-WAIT-CREDIT", {"ped_required": ped_required, "specific_required": specific_required}, {"evaluated_members": len(members)})

    risk = _risk(action, broken, in_grace, window, ctx, policy.ledgers, renewal)
    return ContinuityReport(
        action=action, target_product_id=target.product_id, target_sum_insured_paise=target_sum_insured_paise,
        as_of=as_of.isoformat(), renewal_date=renewal.isoformat(), days_to_renewal=days, portability_window=window,
        members=members, credits_carried=credits, resets=ctx.resets, unknowns=ctx.unknowns, risk_level=risk, trace=ctx.trace,
    )
```

`app/continuity/__init__.py`:
```python
from app.continuity.engine import apply_action_to_ledgers, evaluate
from app.continuity.rules import RULES

__all__ = ["RULES", "apply_action_to_ledgers", "evaluate"]
```

- [ ] **Step 4: Run G1, review the snapshot**

Run: `uv run pytest tests/continuity/test_golden.py -v`
Expected: the key assertions PASS, then `AssertionError: snapshot G1.json created; review it and re-run`.

Open `tests/continuity/golden/G1.json` and check it by hand against spec §6 G1. Then:

Run: `uv run pytest tests/continuity/test_golden.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/core/app/continuity services/core/tests/continuity
git commit -m "feat(S04): continuity engine core with G1 golden case"
```

---

### Task S04.3: Renew, grace and sum-insured decrease cases (G8, G9, G12)

**Files:**
- Modify: `services/core/tests/continuity/test_golden.py` (append)
- Modify only if a test exposes a bug: `services/core/app/continuity/engine.py`

- [ ] **Step 1: Append the tests**

```python
def test_g8_renew_in_grace():
    r = run(Action.renew, "legacy", 5, "2026-11-15")
    assert r.days_to_renewal == -14
    assert codes(r) == ["COVER_DURING_GRACE"]
    assert r.risk_level == RiskLevel.medium
    assert r.credits_carried == ALL_CREDITS
    check_snapshot("G8", r)

def test_g9_renew_after_grace_breaks_continuity():
    r = run(Action.renew, "legacy", 5, "2026-12-05")
    assert r.days_to_renewal == -34
    assert r.risk_level == RiskLevel.high
    assert r.credits_carried == []
    assert r.portability_window == WindowStatus.closed
    assert {(x.member_token, x.credit) for x in r.resets} >= {("MEMBER_02", CreditType.ped_waiting), ("MEMBER_01", CreditType.moratorium)}
    assert ("MEMBER_01", CreditType.ped_waiting) not in {(x.member_token, x.credit) for x in r.resets}
    assert all(m.continuous_months == 0 for m in r.members)
    check_snapshot("G9", r)

def test_g12_si_decrease_trims_newest():
    r = run(Action.si_change, "legacy", 3, "2026-09-25")
    assert r.risk_level == RiskLevel.low
    sum_resets = [x for x in r.resets if x.credit == CreditType.sum_insured]
    assert len(sum_resets) == 3 and all(x.portion_paise == 20_000_000 for x in sum_resets)
    assert all(sum(t.amount_paise for t in m.tranches) == 30_000_000 for m in r.members)
    check_snapshot("G12", r)
```

- [ ] **Step 2: Run the tests**

Run: `uv run pytest tests/continuity/test_golden.py -v`
Expected: the key assertions PASS, and the snapshots are created on the first run. Review `G8.json`, `G9.json` and `G12.json`, then re-run.
Expected: PASS. If a key assertion fails, fix `engine.py` (not the test) unless the test contradicts spec §4/§6. In that case, stop and flag it.

- [ ] **Step 3: Commit**

```bash
git add services/core/tests/continuity services/core/app/continuity
git commit -m "test(S04): renew, grace and sum-insured decrease golden cases"
```

---

### Task S04.4: Migration cases (G2, G3, G7, G13)

**Files:**
- Modify: `services/core/tests/continuity/test_golden.py` (append); `engine.py` only if a test exposes a bug.

- [ ] **Step 1: Append the tests**

```python
def test_g2_migrate_same_si():
    r = run(Action.migrate, "flagship", 5, "2026-09-25")
    assert r.credits_carried == ALL_CREDITS
    assert codes(r) == ["BONUS_TRANSFER_TERMS"]
    assert r.resets == []
    assert r.risk_level == RiskLevel.low
    check_snapshot("G2", r)

def test_g3_migrate_with_enhancement():
    r = run(Action.migrate, "flagship", 10, "2026-09-25")
    assert codes(r) == ["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"]
    assert r.risk_level == RiskLevel.medium
    resets = {(x.member_token, x.credit, x.portion_paise) for x in r.resets}
    for token in ("MEMBER_01", "MEMBER_02", "MEMBER_03"):
        assert (token, CreditType.moratorium, 50_000_000) in resets
        assert (token, CreditType.specific_waiting, 50_000_000) in resets
    assert ("MEMBER_02", CreditType.ped_waiting, 50_000_000) in resets
    assert ("MEMBER_01", CreditType.ped_waiting, 50_000_000) not in resets
    mother = member(r, "MEMBER_02")
    assert [(t.amount_paise, t.since) for t in mother.tranches] == [(50_000_000, "2019-11-01"), (50_000_000, "2026-11-01")]
    assert mother.tranches[1].ped_wait.remaining_months == 36
    assert mother.tranches[1].moratorium_complete is False
    check_snapshot("G3", r)

def test_g7_migrate_short_continuity_underwriting():
    r = run(Action.migrate, "flagship", 5, "2026-09-25", continuous_since="2025-03-01")
    assert "TARGET_UNDERWRITING" in codes(r)
    assert {u.member_token for u in r.unknowns if u.code == "TARGET_UNDERWRITING"} == {"MEMBER_01", "MEMBER_02", "MEMBER_03"}
    assert member(r, "MEMBER_02").tranches[0].ped_wait.remaining_months == 16
    assert r.risk_level == RiskLevel.medium
    check_snapshot("G7", r)

def test_g13_unverified_ped_assumes_36():
    r = run(Action.migrate, "flagship", 5, "2026-09-25", ped_unknown=True)
    assert "FIELD_UNVERIFIED:ped_waiting_months" in codes(r)
    assert member(r, "MEMBER_02").tranches[0].ped_wait.required_months == 36
    check_snapshot("G13", r)
```

- [ ] **Step 2: Run, review snapshots, re-run**

Run: `uv run pytest tests/continuity/test_golden.py -v` (twice, reviewing the new snapshots in between).
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add services/core/tests/continuity services/core/app/continuity
git commit -m "test(S04): migration golden cases incl. enhancement resets and underwriting"
```

---

### Task S04.5: Portability cases and risk (G4, G5, G6, G10, G11)

**Files:**
- Modify: `services/core/tests/continuity/test_golden.py` (append); `engine.py` only if a test exposes a bug.

- [ ] **Step 1: Append the tests**

```python
def test_g4_port_open_window_with_enhancement():
    r = run(Action.port, "other", 10, "2026-09-25")
    assert r.portability_window == WindowStatus.open
    assert {"TARGET_UNDERWRITING", "BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"} <= set(codes(r))
    assert r.risk_level == RiskLevel.medium
    assert ("MEMBER_02", CreditType.ped_waiting, 50_000_000) in {(x.member_token, x.credit, x.portion_paise) for x in r.resets}
    check_snapshot("G4", r)

def test_g5_port_window_closed():
    r = run(Action.port, "other", 5, "2026-10-20")
    assert r.days_to_renewal == 12
    assert r.portability_window == WindowStatus.closed
    assert r.risk_level == RiskLevel.high
    check_snapshot("G5", r)

def test_g6_port_late_discretion():
    r = run(Action.port, "other", 5, "2026-10-10")
    assert r.days_to_renewal == 22
    assert r.portability_window == WindowStatus.late_insurer_discretion
    assert "LATE_PORT_ACCEPTANCE" in codes(r)
    assert r.risk_level == RiskLevel.medium
    check_snapshot("G6", r)

def test_g10_port_moratorium_incomplete_with_declared_condition():
    r = run(Action.port, "other", 5, "2026-09-25", continuous_since="2023-07-01")
    mother = member(r, "MEMBER_02")
    assert mother.tranches[0].moratorium_months_served == 40
    assert mother.tranches[0].moratorium_complete is False
    assert r.risk_level == RiskLevel.high
    check_snapshot("G10", r)

def test_g11_target_shorter_ped_credit():
    r = run(Action.port, "other", 5, "2026-09-25", continuous_since="2025-03-01", ped_months=24)
    ped = member(r, "MEMBER_02").tranches[0].ped_wait
    assert (ped.required_months, ped.served_months, ped.remaining_months) == (24, 20, 4)
    check_snapshot("G11", r)

def test_port_before_window():
    r = run(Action.port, "other", 5, "2026-08-15")
    assert r.portability_window == WindowStatus.before_window

def test_trace_cites_rules():
    r = run(Action.port, "other", 10, "2026-09-25")
    fired = {t.rule_id for t in r.trace}
    assert {"R-PORT-WINDOW", "R-PORT-CARRY", "R-PORT-UW", "R-SI-ENH", "R-SI-ENH-UW", "R-RISK"} <= fired
    assert all(t.citation for t in r.trace)
```

- [ ] **Step 2: Run, review snapshots, re-run**

Run: `uv run pytest tests/continuity -v`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add services/core/tests/continuity services/core/app/continuity
git commit -m "test(S04): portability golden cases, window statuses and rule trace"
```

---

### Task S04.6: Property tests and ledger consistency

**Files:**
- Modify: `services/core/pyproject.toml` (add `hypothesis>=6.112` to the dev group)
- Create: `services/core/tests/continuity/test_properties.py`

**Interfaces:**
- Consumes: `evaluate`, `apply_action_to_ledgers`, `helpers.target`.

- [ ] **Step 1: Write the property tests**

```python
from datetime import date, timedelta
from hypothesis import given, settings, strategies as st
from app.contracts import builders
from app.contracts.common import lakh
from app.contracts.continuity import Action
from app.continuity import apply_action_to_ledgers, evaluate
from tests.continuity.helpers import target

RENEWAL = date(2026, 11, 1)
KIND = {Action.renew: "legacy", Action.si_change: "legacy", Action.migrate: "flagship", Action.port: "other"}

@settings(max_examples=300, deadline=None)
@given(
    action=st.sampled_from(list(Action)),
    since=st.dates(min_value=date(2012, 1, 1), max_value=date(2026, 10, 1)),
    si_lakh=st.sampled_from([3, 5, 7.5, 10, 15]),
    offset=st.integers(min_value=-45, max_value=90),
)
def test_invariants(action, since, si_lakh, offset):
    si = lakh(5) if action == Action.renew else lakh(si_lakh)
    policy = builders.policy_record_a(continuous_since=since.isoformat())
    report = evaluate(policy, action, target(KIND[action]), si, RENEWAL - timedelta(days=offset))
    for m in report.members:
        assert sum(t.amount_paise for t in m.tranches) == si
        for t in m.tranches:
            assert t.ped_wait.remaining_months >= 0 and t.specific_wait.remaining_months >= 0
            assert t.moratorium_complete == (t.moratorium_months_served >= 60)
    assert report.credits_carried == sorted(report.credits_carried)

@settings(max_examples=100, deadline=None)
@given(action=st.sampled_from(list(Action)), si_lakh=st.sampled_from([3, 5, 10]))
def test_apply_action_matches_report(action, si_lakh):
    policy = builders.policy_record_a()
    report = evaluate(policy, action, target(KIND[action]), lakh(si_lakh), date(2026, 9, 25))
    ledgers = apply_action_to_ledgers(policy.ledgers, action, lakh(si_lakh), RENEWAL, insurer_name="X", product_uin="U")
    for ledger, m in zip(ledgers, report.members):
        assert [(t.amount_paise, t.since) for t in ledger.tranches] == [(t.amount_paise, t.since) for t in m.tranches]
        assert ledger.spells[-1].start == "2026-11-01" and ledger.spells[-2].end == "2026-10-31"
```

- [ ] **Step 2: Run the tests**

Run: `uv sync && uv run pytest tests/continuity -v`
Expected: PASS. If Hypothesis finds a counterexample, add it as an explicit regression test in `test_golden.py`, fix `engine.py`, and re-run.

- [ ] **Step 3: Commit**

```bash
git add services/core/pyproject.toml services/core/uv.lock services/core/tests/continuity
git commit -m "test(S04): property tests for continuity invariants and ledger consistency"
```

---

## S04 exit checklist

- [ ] G1–G13 pass with reviewed snapshots committed.
- [ ] Property tests pass (300 and 100 examples).
- [ ] `grep -rn "llm\|httpx\|clock" services/core/app/continuity` returns nothing.
- [ ] PR description maps spec §6 cases to test names; `/code-review` run.

## Self-review record

- **Spec coverage:**
  - Every rule in §4 is implemented in `engine.py` and asserted: R-GRACE (G8, G9), R-SI-ENH/UW (G3, G4), R-SI-DEC (G12), R-MIG-CARRY/UW (G2, G7), R-PORT-* (G4–G6, trace test), R-MORATORIUM-60 (G10), R-WAIT-CREDIT (G7, G11), R-WAIT-MAX (via `_required_wait`), R-INITIAL-WAIT (credits list).
  - Risk §5: G1–G10.
  - Property tests: §6.
- **Addition:** a `broken` kwarg on `apply_action_to_ledgers` plus optional insurer/UIN (spec §2 updated).
- **Known gap flagged, not invented:** R-WAIT-MAX has no dedicated golden case. Add one if S02 finds a product stating more than 36 months.
