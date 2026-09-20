# S06: Approval Snapshot, Contract Diff and Payment Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Money moves only if the final contract still matches what the user approved. Build the approval snapshot, the deterministic contract diff, the gate token and the payment state machine, and prove them with `python -m app.gate demo --scenario match|room_rent_modified|port_underwriting_loading`.

**Architecture:** Pure modules first (builder, diff, token), then I/O:
- `snapshot.py`: `ComparableTerms` builder and approval creation.
- `diff.py`, `scenarios.py`: pure diff and the four insurer-sim mutations.
- `token.py`: HMAC gate token.
- `clients.py`, `fakes.py`: typed httpx clients for payments (:8100) and insurer-sim (:8200), plus in-process fakes behind `httpx.MockTransport`.
- `machine.py`: `GateService`, one transition table, one place (`_move`) where state changes.
- `cli.py`: the rail-slice demo, in-process fakes by default, real services with `--live`.

**Tech Stack:** Python 3.12, Pydantic v2 contracts from S00, httpx (moved to runtime deps), pytest.

**Spec:** `docs/specs/sections/S06-approval-gate.md`. Binding where they disagree: `docs/plans/sections/rail-slice-interfaces.md` (token format 4.3, HTTP seams 4.1 and 4.2, vectors 4.4). Master spec sections 3, 8, 10; S00 sections 3.7 to 3.9 and 4.

## Global Constraints

- No LLM, no DB, no direct clock: time comes from `app.clock.now_iso()` (injectable `now`), never `datetime.now()`. `diff_terms` and the builder are pure.
- Money is integer paise; dates are ISO strings; hashing is exactly `app.contracts.hashing` (`canonical_json`, `terms_hash`). Do not invent contract fields. The only additions assumed are `Receipt.checkout_url` and `Receipt.failure_code` (PR #1, merged).
- Import contracts only from `app.contracts.*`. Owned paths: `services/core/app/gate/**`, `services/core/tests/gate/**`, plus the two fixture files this section produces: `fixtures/comparable_terms_vectors.json` and `fixtures/gate_token_vectors.json`. The only edit outside owned paths is adding `httpx` to `services/core/pyproject.toml` and `uv.lock` (Task S06.5a).
- No secrets, card numbers, phone numbers or captured Pine responses in the repo. Vector secrets are labelled test data.
- Re-check is mandatory on every execute, retries included. The amount guard never relies on `diff_terms` alone.
- TDD, one commit per task on a feature branch (never `master`). Commit messages are plain, with no co-author trailer and no mention of tools.
- Before reporting any task done, from the repo root: `make test` and `make contracts-check` pass.
- Execution order: **S06.1 and S06.3 first** (they emit the vector files that S07.4 and S10.2 consume), then S06.2, S06.4, S06.5a to S06.5d, S06.6. Tasks are numbered by the master plan; this document lists S06.3 right after S06.1 for that reason.

## Resolved ambiguities (decisions made while planning)

1. **Token signature input.** Spec section 6 signs `canonical_json(payload)`; the interfaces sheet 4.3 signs the base64url string of it. The sheet wins: `HMAC_SHA256(secret, b64u(canonical_json(payload)))`, base64url without padding, `exp` in Unix seconds, ttl 120 s, expired when `now_s >= exp`. Check order: malformed, signature, expiry.
2. **`create_approval` signature.** The spec omits inputs the builder needs. Added: `policy: PolicyRecord`, `registry: CorpusRegistry`, and keyword `verification: VerificationTask | None`. Reason: `Evidence` has no outcome field, so "outcome confirmed for this candidate" can only be checked on the S11 `VerificationTask` (matching `evidence_id`, `recommendation_id`, `candidate_id`, `callee_member_token`, `status == completed`, `outcome == confirmed`, confidence >= 0.8 on both). `user_input` evidence (the in-person checkbox) is accepted without a task. `now` is an ISO string as returned by `clock.now_iso()`.
3. **`CorpusRegistry`** is a `Protocol` (`product(id)`, `quote(id)`) defined in `snapshot.py`; S02's registry satisfies it structurally. `FixtureRegistry` backs tests, vectors and the demo from `builders`.
4. **Builder rules the spec leaves open** (S10's TS port must copy them; the vectors pin them):
   - `copays` keeps rules with `mandatory` or a trigger other than `optional_opted`; sorted by (trigger, threshold_age or -1, percent).
   - Effective member co-pay sums mandatory `always`, `entry_age_gte` and `age_gte` rules. For `migrate` and `port` the age basis is current age, otherwise entry age. Capped at 100.
   - Remaining waits are the max over the member's tranches in the ContinuityReport.
   - `cumulative_bonus_paise` is carried only when `bonus` is in `credits_carried`, else 0.
   - `deductible_paise` is the smallest amount of a mandatory, non-`none` option, else 0.
   - Sublimits are kept when the SI falls in their optional `[si_min, si_max)` range.
5. **Diff rules the spec leaves open.** Any difference the table does not model (restoration percent, bonus reduction, unknown sublimit shapes, room-rent band details) is `material` with direction `neutral` and the message "review before paying", so nothing is silently allowed. `no_limit` and `any_room` are the same cover: a swap is informational. Room-rent proportionate deduction is its own change (`room_rent.proportionate_deduction`). Changes are listed material first, then informational, stable within each.
6. **State table additions** (spec graph plus): `approved -> ready` (a re-approval reuses the mandate), `rechecking -> ready` (insurer-sim unreachable: never pay, allow retry). `paying` is not cancellable (money may be in flight). Expiry applies only to resting states. If `fallback_checkout` polling times out the record stays `paying`; a second execute returns 409 and `poll_payment` resumes, so a retry can never open a second order.
7. **Idempotency key** is `<approval_id>:<attempt>`. The attempt number increases only after a definitive failure (failed Receipt or an API error reply), so a retry after a transport error replays the same key.
8. **Acceptance test 10** (spec: pytest starts both services as subprocesses) is met with in-process fakes plus a subprocess run of `python -m app.gate`, and an opt-in live test (`RAIL_LIVE=1`) against the real S07 and S10 services. The real services do not exist yet in this slice.
9. **Memory update** (`paid -> memory_updated`) is a hook (`on_paid`) supplied by S08/S03; without it the slice ends at `paid`, as the interfaces sheet requires. The issuance is read from `GET /v1/quotes/:ref/issuance` after `paid`.
10. **Audit:** every `_move` emits an event dict (`type`, `household_id`, `at`, `summary`, `data`) to an injectable sink; S08 wires the real log. `gate.paused` carries only `changes[].path` and severity.
11. **Test numbering.** Spec section 7 lists test 8 after 10; the map below follows the spec's numbers. The spec's example unknown `TARGET_UNDERWRITING` is not on the household A candidate (its unknowns are `BONUS_TRANSFER_TERMS` and `ENHANCEMENT_UNDERWRITING`), so the test adds it to the candidate.
12. **Vector inputs.** `comparable_terms_vectors.json` inputs are the builder's `AssemblyInputs` (product terms, quote fields, continuity report, member ages, cumulative bonus). S10 must reproduce product-derived fields and the hash byte for byte; continuity-derived fields are accepted from `context`.

## Prerequisites

- S00 merged (contracts, `builders`, `hashing`, `clock`, `ids`). PR #1 (`Receipt.checkout_url`, `failure_code`) merged. `cd services/core && uv sync` done.
- Worktree on a feature branch, for example `feat/s06-gate`.

## Acceptance map (S06 section 7)

| # | Acceptance test | Named test |
|---|---|---|
| 1 | diff on scenarios | `test_diff.py::test_match_scenario_has_no_changes`, `::test_room_rent_modified_pauses_and_shows_both_sides`, `::test_port_underwriting_loading_is_material`, `::test_version_revised_is_informational_only` |
| 2 | hash stability | `test_snapshot_build.py::test_hash_is_stable_when_list_orders_are_shuffled`, `::test_vectors_file_matches_the_builder` |
| 3 | state machine | `test_execute.py::test_match_pays_exactly_once_and_reaches_memory_updated`, `::test_room_rent_modified_pauses_without_calling_payments_execute`; `test_reapprove.py::test_reapprove_supersedes_and_carries_the_final_terms` |
| 4 | amount guard | `test_execute.py::test_amount_guard_holds_when_diff_terms_wrongly_says_matched` |
| 5 | illegal transitions | `test_transitions.py::test_every_illegal_pair_raises` (one case per pair), `test_execute.py::test_execute_before_ready_is_illegal_and_calls_nothing` |
| 6 | gate token | `test_token.py::test_tampered_amount_fails`, `::test_expired_token_fails`, `::test_vectors_file_matches_and_every_case_verifies` |
| 7 | unacknowledged unknowns | `test_approval.py::test_unacknowledged_unknown_is_refused` |
| 8 | retry re-fetches final terms | `test_execute.py::test_retry_after_payment_failed_fetches_final_terms_again` |
| 9 | policyholder confirmation | `test_approval.py::test_non_policyholder_without_confirmation_is_refused`, `::test_declined_voice_evidence_is_refused`, `::test_confirmed_voice_evidence_is_attached`, `::test_in_person_checkbox_fallback_is_attached`, `::test_policyholder_needs_no_confirmation` |
| 10 | rail slice CLI | `test_cli.py::test_match_ends_paid_with_exactly_one_execute_call`, `::test_room_rent_modified_pauses_with_the_diff_printed_and_no_execute`, `::test_module_entry_point_runs_as_a_subprocess`, opt-in `::test_live_demo_against_the_real_services` |

Extra coverage from the interfaces sheet: `test_execute.py::test_two_simultaneous_executes_one_gets_409` (concurrency), `test_fallback_checkout.py` (202 pending, polling, issuance read, timeout), `test_reapprove.py::test_higher_premium_needs_a_new_consent_and_mandate`.

## File map

```
services/core/pyproject.toml                          httpx moved to runtime dependencies (S06.5a)
services/core/uv.lock                                 regenerated (S06.5a)
services/core/app/gate/__init__.py                    empty
services/core/app/gate/errors.py                      typed errors with API codes
services/core/app/gate/fixture_registry.py            CorpusRegistry backed by builders
services/core/app/gate/snapshot.py                    build_comparable_terms (S06.1), create_approval (S06.4)
services/core/app/gate/terms_vectors.py               emits fixtures/comparable_terms_vectors.json
services/core/app/gate/token.py                       issue_gate_token, verify_gate_token
services/core/app/gate/token_vectors.py               emits fixtures/gate_token_vectors.json
services/core/app/gate/scenarios.py                   apply_scenario (four insurer-sim mutations)
services/core/app/gate/diff.py                        diff_terms, format_rupees
services/core/app/gate/clients.py                     PaymentsClient, InsurerSimClient, wire models
services/core/app/gate/fakes.py                       FakePayments, FakeInsurerSim, make_fakes
services/core/app/gate/machine.py                     TRANSITIONS, GateService
services/core/app/gate/cli.py, __main__.py            demo command
services/core/tests/gate/__init__.py
services/core/tests/gate/conftest.py                  sets GATE_HMAC_SECRET
services/core/tests/gate/helpers.py                   Rig: GateService wired to the fakes
services/core/tests/gate/test_snapshot_build.py, test_token.py, test_diff.py, test_approval.py,
    test_clients.py, test_transitions.py, test_machine_setup.py, test_execute.py,
    test_fallback_checkout.py, test_reapprove.py, test_cli.py
fixtures/comparable_terms_vectors.json                produced by S06.1, consumed by S10.2
fixtures/gate_token_vectors.json                      produced by S06.3, consumed by S07.4
```

Every code block below was executed in a scratch copy in the order given; the pass counts quoted are the observed ones.

---

### Task S06.1: ComparableTerms builder, sorting, hash, and `comparable_terms_vectors.json`

**Files:**
- Create: `services/core/app/gate/__init__.py` (empty), `errors.py`, `fixture_registry.py`, `snapshot.py`, `terms_vectors.py`
- Create: `services/core/tests/gate/__init__.py` (empty), `services/core/tests/gate/test_snapshot_build.py`
- Create (generated): `fixtures/comparable_terms_vectors.json`

**Interfaces:**
- Consumes: `builders.recommendation_a`, `policy_record_a`, `product`, `quote`, `continuity_report_renew_a`, `known`, `terms_legacy`; `hashing.terms_hash`.
- Produces:
  - `snapshot.CorpusRegistry` (Protocol), `MemberAges`, `AssemblyInputs`.
  - `snapshot.assemble_comparable_terms(inp: AssemblyInputs) -> ComparableTerms` (pure).
  - `snapshot.assembly_inputs(rec, candidate_id, policy, registry) -> AssemblyInputs`.
  - `snapshot.build_comparable_terms(rec, candidate_id, policy, registry) -> ComparableTerms`.
  - `fixture_registry.FixtureRegistry`; `errors.*` (all gate errors, declared once).
  - `terms_vectors.input_cases()`, `build_vectors()`, `render()`, `VECTORS_PATH`; the file `fixtures/comparable_terms_vectors.json`, a JSON list of `{name, input, output, terms_hash}`.

- [ ] **Step 1: Create the empty packages and write the failing test**

```bash
mkdir -p services/core/app/gate services/core/tests/gate
touch services/core/app/gate/__init__.py services/core/tests/gate/__init__.py
```

`services/core/tests/gate/test_snapshot_build.py`:

```python
import json
import pytest
from app.contracts import builders
from app.contracts.common import Fact, FactStatus, lakh
from app.contracts.hashing import terms_hash
from app.contracts.terms import CopayTrigger, RoomRentKind
from app.gate import terms_vectors
from app.gate.errors import TermsNotVerified
from app.gate.fixture_registry import FixtureRegistry
from app.gate.snapshot import assemble_comparable_terms, assembly_inputs, build_comparable_terms

def hero_terms():
    return build_comparable_terms(builders.recommendation_a(), "cand_FIXTURE_MIG", builders.policy_record_a(), FixtureRegistry())

def case(name):
    return dict(terms_vectors.input_cases())[name]

def test_hero_terms_come_from_product_quote_and_continuity():
    t = hero_terms()
    assert (t.action.value, t.product_id, t.uin) == ("migrate", "test-flagship", "TSTHLIP00002V012526")
    assert t.member_tokens == ["MEMBER_01", "MEMBER_02", "MEMBER_03"]
    assert t.sum_insured_paise == lakh(10) and t.premium_paise == 5_200_000 and t.gst_included is True
    assert t.cumulative_bonus_paise == lakh(3)
    assert [b.kind for b in t.room_rent.bands] == [RoomRentKind.any_room]
    assert t.period_start == "2026-11-01"
    assert [c.value for c in t.credits_carried] == sorted(c.value for c in t.credits_carried)
    assert terms_hash(t).startswith("sha256:")

def test_room_rent_keeps_only_the_band_at_si():
    five = assemble_comparable_terms(case("renew_legacy_5L_band_and_sublimit_apply"))
    two = assemble_comparable_terms(case("renew_legacy_2L_lower_band_no_sublimit"))
    assert len(five.room_rent.bands) == 1 and five.room_rent.bands[0].per_day_limit_paise == 500_000
    assert two.room_rent.bands[0].per_day_limit_paise == 200_000
    assert len(five.sublimits) == 1 and two.sublimits == []

def test_effective_copay_uses_entry_age_on_renewal():
    t = assemble_comparable_terms(case("renew_legacy_5L_member_entry_age_62_copay"))
    assert {m.member_token: m.copay_percent_effective for m in t.members} == {"MEMBER_01": 20.0, "MEMBER_02": 0.0, "MEMBER_03": 0.0}

def test_copays_mandatory_plus_conditional_sorted_optional_dropped():
    t = assemble_comparable_terms(case("mixed_rules_sorted_and_filtered"))
    assert [(c.trigger, c.percent) for c in t.copays] == [
        (CopayTrigger.always, 5), (CopayTrigger.entry_age_gte, 20), (CopayTrigger.outside_network, 10)]
    assert [(s.category.value, s.basis) for s in t.sublimits] == [
        ("cataract", "per_claim"), ("cataract", "per_eye"), ("joint_replacement", "per_claim")]

def test_hash_is_stable_when_list_orders_are_shuffled():  # S06 acceptance 2
    a = assemble_comparable_terms(case("mixed_rules_sorted_and_filtered"))
    b = assemble_comparable_terms(case("mixed_rules_shuffled_inputs_same_hash"))
    assert a == b and terms_hash(a) == terms_hash(b)

def test_unknown_product_fact_is_refused():
    inp = assembly_inputs(builders.recommendation_a(), "cand_FIXTURE_MIG", builders.policy_record_a(), FixtureRegistry())
    bad = inp.terms.model_copy(update={"room_rent": Fact(value=None, status=FactStatus.unknown)})
    with pytest.raises(TermsNotVerified):
        assemble_comparable_terms(inp.model_copy(update={"terms": bad}))

def test_unknown_candidate_is_refused():
    with pytest.raises(TermsNotVerified):
        build_comparable_terms(builders.recommendation_a(), "cand_NOPE", builders.policy_record_a(), FixtureRegistry())

def test_vectors_file_matches_the_builder():
    on_disk = terms_vectors.VECTORS_PATH.read_text()
    assert on_disk == terms_vectors.render(), "run: cd services/core && uv run python -m app.gate.terms_vectors"
    cases = json.loads(on_disk)
    assert len(cases) >= 6
    by = {c["name"]: c for c in cases}
    assert by["mixed_rules_sorted_and_filtered"]["terms_hash"] == by["mixed_rules_shuffled_inputs_same_hash"]["terms_hash"]
    for c in cases:
        assert c["terms_hash"] == terms_hash(c["output"]), c["name"]
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd services/core && uv run pytest tests/gate/test_snapshot_build.py -q`
Expected: collection error `ImportError: cannot import name 'terms_vectors' from 'app.gate'`.

- [ ] **Step 3: Implement**

`services/core/app/gate/errors.py`:

```python
class GateError(Exception):
    """Base class. `code` maps to the API error code (master spec section 10)."""
    code = "GATE_ERROR"
    http_status = 400

class TermsNotVerified(GateError):
    code = "TERMS_NOT_VERIFIED"

class CandidateNotEligible(GateError):
    code = "CANDIDATE_NOT_ELIGIBLE"

class UnacknowledgedUnknowns(GateError):
    code = "UNACKNOWLEDGED_UNKNOWNS"

    def __init__(self, codes: list[str]):
        super().__init__("unacknowledged unknowns: " + ", ".join(codes))
        self.codes = codes

class PolicyholderNotConfirmed(GateError):
    code = "POLICYHOLDER_NOT_CONFIRMED"

class IllegalTransition(GateError):
    code = "ILLEGAL_TRANSITION"
    http_status = 409

class ExecuteInProgress(GateError):
    code = "EXECUTE_IN_PROGRESS"
    http_status = 409

class ConsentNotGranted(GateError):
    code = "CONSENT_NOT_GRANTED"
    http_status = 409

class MandateNotActive(GateError):
    code = "MANDATE_NOT_ACTIVE"
    http_status = 409

class UnknownApproval(GateError):
    code = "APPROVAL_NOT_FOUND"
    http_status = 404

class GateTokenInvalid(GateError):
    code = "GATE_TOKEN_INVALID"
    http_status = 403

    def __init__(self, reason: str):
        super().__init__(f"gate token invalid: {reason}")
        self.reason = reason
```

`services/core/app/gate/fixture_registry.py`:

```python
"""Corpus registry backed by app.contracts.builders. Used by tests, vectors and the demo CLI until S02 has verified terms."""
from app.contracts import builders
from app.contracts.corpus import ProductVersion, QuoteSnapshot

_PREMIUM_RUPEES = {("legacy", 5): 36_500, ("legacy", 10): 48_000, ("flagship", 5): 39_000,
                   ("flagship", 10): 52_000, ("other", 5): 33_000, ("other", 10): 45_000}

class FixtureRegistry:
    def __init__(self) -> None:
        self._products = {p.product_id: p for p in (builders.product(k) for k in ("legacy", "flagship", "other"))}
        self._quotes = {}
        for (kind, si), rupees in _PREMIUM_RUPEES.items():
            q = builders.quote(kind, si, rupees)
            self._quotes[q.quote_id] = q

    def product(self, product_id: str) -> ProductVersion:
        return self._products[product_id]

    def quote(self, quote_id: str) -> QuoteSnapshot:
        return self._quotes[quote_id]
```

`services/core/app/gate/snapshot.py` (S06.4 later extends the imports and appends approval creation):

```python
"""ComparableTerms construction (S06 section 3). Pure: no clock, no network."""
from typing import Protocol
from app.contracts.common import Model, Paise
from app.contracts.continuity import Action, ContinuityReport, CreditType
from app.contracts.corpus import ProductVersion, QuoteSnapshot
from app.contracts.decision import Candidate, Recommendation
from app.contracts.gate import ComparableTerms, MemberTerms
from app.contracts.memory import PolicyRecord
from app.contracts.terms import CopayRule, CopayTrigger, PolicyTerms, PolicyType, RoomRentRule, Sublimit
from app.gate.errors import TermsNotVerified

class CorpusRegistry(Protocol):
    def product(self, product_id: str) -> ProductVersion: ...
    def quote(self, quote_id: str) -> QuoteSnapshot: ...

class MemberAges(Model):
    age: int
    entry_age: int

class AssemblyInputs(Model):
    """Everything the pure builder needs. Serialised as the input of fixtures/comparable_terms_vectors.json."""
    action: Action
    insurer_id: str
    product_id: str
    uin: str
    terms: PolicyTerms
    policy_type: PolicyType
    sum_insured_paise: Paise
    premium_paise: Paise
    gst_included: bool
    continuity: ContinuityReport
    member_ages: dict[str, MemberAges]
    cumulative_bonus_paise: Paise

def _known(terms: PolicyTerms, name: str):
    fact = getattr(terms, name)
    if fact.value is None:
        raise TermsNotVerified(f"{name} is not a known value for this product")
    return fact.value

def _room_rent_at(rule: RoomRentRule, si: int) -> RoomRentRule:
    for b in rule.bands:
        if b.si_min_paise <= si and (b.si_max_paise is None or si < b.si_max_paise):
            return RoomRentRule(bands=[b], proportionate_deduction=rule.proportionate_deduction)
    raise TermsNotVerified(f"no room-rent band covers sum insured {si}")

def _copay_key(c: CopayRule) -> tuple:
    return (c.trigger.value, -1 if c.threshold_age is None else c.threshold_age, c.percent)

def _kept_copays(rules: list[CopayRule]) -> list[CopayRule]:
    """Mandatory rules plus conditional ones (hashed too, so adding one is detected). Optional, un-opted rules are dropped."""
    return sorted((r for r in rules if r.mandatory or r.trigger != CopayTrigger.optional_opted), key=_copay_key)

def _effective_copay(rules: list[CopayRule], ages: MemberAges, action: Action) -> float:
    pct = 0.0
    for r in rules:
        if not r.mandatory:
            continue
        if r.trigger == CopayTrigger.always:
            pct += r.percent
        elif r.trigger == CopayTrigger.entry_age_gte and r.threshold_age is not None:
            # a migrate or port starts a new entry with the target insurer, so current age counts
            basis = ages.age if action in (Action.migrate, Action.port) else ages.entry_age
            if basis >= r.threshold_age:
                pct += r.percent
        elif r.trigger == CopayTrigger.age_gte and r.threshold_age is not None and ages.age >= r.threshold_age:
            pct += r.percent
    return min(pct, 100.0)

def _sublimits_at(items: list[Sublimit], si: int) -> list[Sublimit]:
    kept = [s for s in items
            if (s.si_min_paise is None or s.si_min_paise <= si) and (s.si_max_paise is None or si < s.si_max_paise)]
    return sorted(kept, key=lambda s: (s.category.value, s.basis))

def _deductible(terms: PolicyTerms) -> int:
    for opt in _known(terms, "deductible_options"):
        if opt.mandatory and opt.kind.value != "none" and opt.amounts_paise:
            return min(opt.amounts_paise)
    return 0

def assemble_comparable_terms(inp: AssemblyInputs) -> ComparableTerms:
    t, si, rep = inp.terms, inp.sum_insured_paise, inp.continuity
    copays = _kept_copays(_known(t, "copays"))
    members = []
    for m in sorted(rep.members, key=lambda x: x.member_token):
        ages = inp.member_ages.get(m.member_token)
        if ages is None:
            raise TermsNotVerified(f"no age data for {m.member_token}")
        members.append(MemberTerms(
            member_token=m.member_token,
            copay_percent_effective=_effective_copay(copays, ages, inp.action),
            ped_waiting_remaining_months=max((tr.ped_wait.remaining_months for tr in m.tranches), default=0),
            specific_waiting_remaining_months=max((tr.specific_wait.remaining_months for tr in m.tranches), default=0)))
    return ComparableTerms(
        action=inp.action, insurer_id=inp.insurer_id, product_id=inp.product_id, uin=inp.uin, policy_type=inp.policy_type,
        member_tokens=sorted(m.member_token for m in rep.members),
        sum_insured_paise=si,
        cumulative_bonus_paise=inp.cumulative_bonus_paise if CreditType.bonus in rep.credits_carried else 0,
        premium_paise=inp.premium_paise, gst_included=inp.gst_included,
        room_rent=_room_rent_at(_known(t, "room_rent"), si), copays=copays, deductible_paise=_deductible(t),
        restoration=_known(t, "restoration"), bonus=_known(t, "bonus"),
        sublimits=_sublimits_at(_known(t, "sublimits"), si), members=members,
        credits_carried=sorted(rep.credits_carried, key=lambda c: c.value),
        period_start=rep.renewal_date)

def assembly_inputs(rec: Recommendation, candidate_id: str, policy: PolicyRecord, registry: CorpusRegistry) -> AssemblyInputs:
    cand: Candidate = next((c for c in rec.candidates if c.candidate_id == candidate_id), None)
    if cand is None:
        raise TermsNotVerified(f"candidate {candidate_id} is not in recommendation {rec.recommendation_id}")
    if cand.quote_id is None:
        raise TermsNotVerified(f"candidate {candidate_id} has no quote")
    product, quote = registry.product(cand.product_id), registry.quote(cand.quote_id)
    if quote.sum_insured_paise != cand.sum_insured_paise:
        raise TermsNotVerified("quote sum insured differs from the candidate")
    ages = {}
    for m in policy.schedule.members:
        if m.age.value is None or m.entry_age.value is None:
            raise TermsNotVerified(f"age or entry age unknown for {m.member_token}")
        ages[m.member_token] = MemberAges(age=m.age.value, entry_age=m.entry_age.value)
    return AssemblyInputs(
        action=cand.action, insurer_id=product.insurer_id, product_id=product.product_id, uin=product.uin, terms=product.terms,
        policy_type=quote.policy_type, sum_insured_paise=cand.sum_insured_paise, premium_paise=quote.premium_paise,
        gst_included=quote.gst_included, continuity=cand.continuity, member_ages=ages,
        cumulative_bonus_paise=policy.schedule.cumulative_bonus_paise.value or 0)

def build_comparable_terms(rec: Recommendation, candidate_id: str, policy: PolicyRecord, registry: CorpusRegistry) -> ComparableTerms:
    return assemble_comparable_terms(assembly_inputs(rec, candidate_id, policy, registry))
```

`services/core/app/gate/terms_vectors.py`:

```python
"""Emit fixtures/comparable_terms_vectors.json. Run: cd services/core && uv run python -m app.gate.terms_vectors
S10's TS builder must reproduce `output` and `terms_hash` from `input` for the product-derived fields."""
import json
from pathlib import Path
from app.contracts import builders
from app.contracts.common import lakh
from app.contracts.hashing import terms_hash
from app.contracts.terms import CopayRule, CopayTrigger, Sublimit, SublimitCategory
from app.gate.fixture_registry import FixtureRegistry
from app.gate.snapshot import AssemblyInputs, MemberAges, assembly_inputs, assemble_comparable_terms

VECTORS_PATH = Path(__file__).resolve().parents[4] / "fixtures" / "comparable_terms_vectors.json"

def _ages(**overrides: tuple[int, int]) -> dict[str, MemberAges]:
    base = {"MEMBER_01": (64, 57), "MEMBER_02": (62, 55), "MEMBER_03": (29, 22)}
    base.update(overrides)
    return {t: MemberAges(age=a, entry_age=e) for t, (a, e) in base.items()}

def _legacy_renew(si_lakh: float, premium_rupees: int, **ages: tuple[int, int]) -> AssemblyInputs:
    p = builders.product("legacy")
    q = builders.quote("legacy", si_lakh, premium_rupees)
    rep = builders.continuity_report_renew_a().model_copy(update={"target_sum_insured_paise": lakh(si_lakh)})
    return AssemblyInputs(action=rep.action, insurer_id=p.insurer_id, product_id=p.product_id, uin=p.uin, terms=p.terms,
                          policy_type=q.policy_type, sum_insured_paise=lakh(si_lakh), premium_paise=q.premium_paise,
                          gst_included=q.gst_included, continuity=rep, member_ages=_ages(**ages), cumulative_bonus_paise=lakh(3))

def _mixed_rules() -> AssemblyInputs:
    """Several co-pays and sublimits, in an order the builder must normalise; one optional rule that must be dropped."""
    base = _legacy_renew(10, 48_000)
    t = base.terms
    copays = [
        CopayRule(percent=10, trigger=CopayTrigger.outside_network, mandatory=False, description="10% outside network"),
        CopayRule(percent=20, trigger=CopayTrigger.entry_age_gte, threshold_age=61, mandatory=True, description="20% entry age 61+"),
        CopayRule(percent=5, trigger=CopayTrigger.always, mandatory=True, description="5% always"),
        CopayRule(percent=15, trigger=CopayTrigger.optional_opted, mandatory=False, description="Optional co-pay, not opted"),
    ]
    subs = [
        Sublimit(category=SublimitCategory.joint_replacement, limit_paise=lakh(1), basis="per_claim", description="Joint replacement"),
        Sublimit(category=SublimitCategory.cataract, limit_paise=4_000_000, basis="per_eye", description="Cataract per eye"),
        Sublimit(category=SublimitCategory.cataract, limit_paise=8_000_000, basis="per_claim", description="Cataract per claim"),
    ]
    t = t.model_copy(update={"copays": builders.known(copays), "sublimits": builders.known(subs)})
    return base.model_copy(update={"terms": t, "member_ages": _ages(MEMBER_02=(62, 61))})

def _shuffled(inp: AssemblyInputs) -> AssemblyInputs:
    t = inp.terms
    t = t.model_copy(update={"copays": builders.known(list(reversed(t.copays.value))),
                             "sublimits": builders.known(list(reversed(t.sublimits.value)))})
    rep = inp.continuity.model_copy(update={"members": list(reversed(inp.continuity.members)),
                                            "credits_carried": list(reversed(inp.continuity.credits_carried))})
    return inp.model_copy(update={"terms": t, "continuity": rep})

def input_cases() -> list[tuple[str, AssemblyInputs]]:
    hero = assembly_inputs(builders.recommendation_a(), "cand_FIXTURE_MIG", builders.policy_record_a(), FixtureRegistry())
    mixed = _mixed_rules()
    return [
        ("migrate_flagship_10L_household_a", hero),
        ("renew_legacy_5L_band_and_sublimit_apply", _legacy_renew(5, 36_500)),
        ("renew_legacy_5L_member_entry_age_62_copay", _legacy_renew(5, 36_500, MEMBER_01=(70, 62))),
        ("renew_legacy_2L_lower_band_no_sublimit", _legacy_renew(2, 20_000)),
        ("mixed_rules_sorted_and_filtered", mixed),
        ("mixed_rules_shuffled_inputs_same_hash", _shuffled(mixed)),
    ]

def build_vectors() -> list[dict]:
    out = []
    for name, inp in input_cases():
        terms = assemble_comparable_terms(inp)
        out.append({"name": name, "input": inp.model_dump(mode="json"), "output": terms.model_dump(mode="json"),
                    "terms_hash": terms_hash(terms)})
    return out

def render() -> str:
    return json.dumps(build_vectors(), indent=2, ensure_ascii=False) + "\n"

def main() -> None:
    VECTORS_PATH.write_text(render())
    print(f"wrote {VECTORS_PATH}")

if __name__ == "__main__":
    main()
```

- [ ] **Step 4: Emit the vectors and run the tests**

Run: `cd services/core && uv run python -m app.gate.terms_vectors && uv run pytest tests/gate/test_snapshot_build.py -q`
Expected: `wrote .../fixtures/comparable_terms_vectors.json`, then `8 passed`. (Before the file is emitted, `test_vectors_file_matches_the_builder` fails with `FileNotFoundError`.) The file holds 6 cases; `mixed_rules_sorted_and_filtered` and `mixed_rules_shuffled_inputs_same_hash` share one `terms_hash`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check` (from the repo root).

```bash
git add services/core/app/gate services/core/tests/gate fixtures/comparable_terms_vectors.json
git commit -m "gate: ComparableTerms builder with sorted lists, hash and shared vectors (S06.1)"
```

---

### Task S06.3: Gate token and `gate_token_vectors.json`

**Files:**
- Create: `services/core/app/gate/token.py`, `token_vectors.py`
- Create: `services/core/tests/gate/test_token.py`
- Create (generated): `fixtures/gate_token_vectors.json`

**Interfaces:**
- Consumes: `hashing.canonical_json`, `errors.GateTokenInvalid` (S06.1), `app.clock.now_iso`.
- Produces:
  - `token.issue_gate_token(approval_id, terms_hash, quote_ref, amount_paise, ttl_s=120, *, secret=None, now_s=None) -> str`.
  - `token.verify_gate_token(token, *, secret=None, now_s=None) -> dict`, raising `GateTokenInvalid` with `.reason` in `malformed | bad_signature | expired`. `secret` defaults to env `GATE_HMAC_SECRET`.
  - `fixtures/gate_token_vectors.json`, a list of 13 cases `{name, token, verify_secret, now_s, expect}` with `expect = {valid:true, payload}` or `{valid:false, reason}`. Names: `valid`, `valid_one_second_before_expiry`, `expired_at_boundary`, `expired_long_ago`, `tampered_amount`, `tampered_terms_hash`, `tampered_quote_ref`, `tampered_exp_extended`, `wrong_secret`, `malformed_no_dot`, `malformed_three_parts`, `malformed_empty`, `malformed_payload_not_json`. S07.4 verifies the same file in vitest.

- [ ] **Step 1: Write the failing test**

`services/core/tests/gate/test_token.py`:

```python
import json
import pytest
from app.gate import token_vectors
from app.gate.errors import GateTokenInvalid
from app.gate.token import issue_gate_token, verify_gate_token

S, NOW = "unit-test-secret", 1_800_000_000
ARGS = ("apr_T1", "sha256:" + "c" * 64, "qr_T1", 5_200_000)

def test_roundtrip_returns_payload():
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    assert verify_gate_token(tok, secret=S, now_s=NOW + 10) == {
        "approval_id": "apr_T1", "terms_hash": ARGS[1], "quote_ref": "qr_T1", "amount_paise": 5_200_000, "exp": NOW + 120}

def test_format_is_two_base64url_parts_without_padding():
    body, sig = issue_gate_token(*ARGS, secret=S, now_s=NOW).split(".")
    assert "=" not in body + sig and "+" not in body + sig and "/" not in body + sig

def test_tampered_amount_fails():  # S06 acceptance 6
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    forged = token_vectors._tamper(tok, amount_paise=1)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(forged, secret=S, now_s=NOW)
    assert e.value.reason == "bad_signature"

def test_expired_token_fails():  # S06 acceptance 6
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(tok, secret=S, now_s=NOW + 121)
    assert e.value.reason == "expired"

def test_secret_from_environment(monkeypatch):
    monkeypatch.setenv("GATE_HMAC_SECRET", "env-secret")
    tok = issue_gate_token(*ARGS, now_s=NOW)
    assert verify_gate_token(tok, now_s=NOW)["approval_id"] == "apr_T1"
    with pytest.raises(GateTokenInvalid):
        verify_gate_token(tok, secret="other", now_s=NOW)

def test_missing_secret_refuses_to_issue(monkeypatch):
    monkeypatch.delenv("GATE_HMAC_SECRET", raising=False)
    with pytest.raises(GateTokenInvalid):
        issue_gate_token(*ARGS, now_s=NOW)

def test_vectors_file_matches_and_every_case_verifies():
    on_disk = token_vectors.VECTORS_PATH.read_text()
    assert on_disk == token_vectors.render(), "run: cd services/core && uv run python -m app.gate.token_vectors"
    cases = json.loads(on_disk)
    assert len(cases) >= 6
    assert {"valid", "tampered_amount", "tampered_terms_hash", "wrong_secret"} <= {c["name"] for c in cases}
    assert any(c["name"].startswith("expired") for c in cases) and any(c["name"].startswith("malformed") for c in cases)
    for c in cases:
        if c["expect"]["valid"]:
            assert verify_gate_token(c["token"], secret=c["verify_secret"], now_s=c["now_s"]) == c["expect"]["payload"], c["name"]
        else:
            with pytest.raises(GateTokenInvalid) as e:
                verify_gate_token(c["token"], secret=c["verify_secret"], now_s=c["now_s"])
            assert e.value.reason == c["expect"]["reason"], c["name"]
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd services/core && uv run pytest tests/gate/test_token.py -q`
Expected: collection error `ImportError: cannot import name 'token_vectors' from 'app.gate'`.

- [ ] **Step 3: Implement**

`services/core/app/gate/token.py`:

```python
"""Gate token (interfaces sheet 4.3). Format:
    b64u(canonical_json(payload)) + "." + b64u(HMAC_SHA256(secret, b64u(canonical_json(payload))))
payload = {approval_id, terms_hash, quote_ref, amount_paise, exp}; exp is Unix seconds. The TS port lives in services/payments."""
import base64
import binascii
import hashlib
import hmac
import json
import os
from datetime import datetime
from app import clock
from app.contracts.hashing import canonical_json
from app.gate.errors import GateTokenInvalid

TTL_SECONDS = 120
_FIELDS = {"approval_id": str, "terms_hash": str, "quote_ref": str, "amount_paise": int, "exp": int}

def _b64u(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

def _unb64u(text: str) -> bytes:
    if not text or any(ch not in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_" for ch in text):
        raise ValueError("not base64url")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))

def _secret(secret: str | None) -> bytes:
    value = secret if secret is not None else os.environ.get("GATE_HMAC_SECRET", "")
    if not value:
        raise GateTokenInvalid("GATE_HMAC_SECRET is not set")
    return value.encode("utf-8")

def _now_s() -> int:
    return int(datetime.fromisoformat(clock.now_iso().replace("Z", "+00:00")).timestamp())

def _sign(body: str, secret: bytes) -> str:
    return _b64u(hmac.new(secret, body.encode("ascii"), hashlib.sha256).digest())

def issue_gate_token(approval_id: str, terms_hash: str, quote_ref: str, amount_paise: int,
                     ttl_s: int = TTL_SECONDS, *, secret: str | None = None, now_s: int | None = None) -> str:
    payload = {"approval_id": approval_id, "terms_hash": terms_hash, "quote_ref": quote_ref,
               "amount_paise": amount_paise, "exp": (_now_s() if now_s is None else now_s) + ttl_s}
    body = _b64u(canonical_json(payload).encode("utf-8"))
    return f"{body}.{_sign(body, _secret(secret))}"

def verify_gate_token(token: str, *, secret: str | None = None, now_s: int | None = None) -> dict:
    """Return the payload, or raise GateTokenInvalid with reason malformed | bad_signature | expired."""
    parts = token.split(".") if isinstance(token, str) else []
    if len(parts) != 2:
        raise GateTokenInvalid("malformed")
    body, sig = parts
    try:
        _unb64u(sig)
        payload = json.loads(_unb64u(body).decode("utf-8"))
    except (ValueError, UnicodeDecodeError, binascii.Error):
        raise GateTokenInvalid("malformed") from None
    if not isinstance(payload, dict) or set(payload) != set(_FIELDS) or any(
            type(payload[k]) is not t for k, t in _FIELDS.items()):
        raise GateTokenInvalid("malformed")
    if not hmac.compare_digest(sig, _sign(body, _secret(secret))):
        raise GateTokenInvalid("bad_signature")
    if (_now_s() if now_s is None else now_s) >= payload["exp"]:
        raise GateTokenInvalid("expired")
    return payload
```

`services/core/app/gate/token_vectors.py`:

```python
"""Emit fixtures/gate_token_vectors.json. Run: cd services/core && uv run python -m app.gate.token_vectors
Each case: verify `token` with `verify_secret` at `now_s`; `expect` is {valid:true, payload} or {valid:false, reason}.
Reasons: malformed | bad_signature | expired. Check order: malformed, signature, expiry (expired when now_s >= exp).
The secrets below are test data, not credentials."""
import base64
import json
from pathlib import Path
from app.contracts.hashing import canonical_json
from app.gate.token import issue_gate_token

VECTORS_PATH = Path(__file__).resolve().parents[4] / "fixtures" / "gate_token_vectors.json"
SECRET = "gate-vector-secret-not-for-production"
OTHER_SECRET = "a-different-secret-not-for-production"
NOW_S = 1_790_000_000
BASE = dict(approval_id="apr_VECTOR_1", terms_hash="sha256:" + "a" * 64, quote_ref="qr_VECTOR_1", amount_paise=5_200_000)

def _tamper(token: str, **changes) -> str:
    """Swap in a different payload but keep the original signature."""
    body, sig = token.split(".")
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    payload.update(changes)
    forged = base64.urlsafe_b64encode(canonical_json(payload).encode()).rstrip(b"=").decode()
    return f"{forged}.{sig}"

def _case(name: str, token: str, expect: dict, *, verify_secret: str = SECRET, now_s: int = NOW_S) -> dict:
    return {"name": name, "token": token, "verify_secret": verify_secret, "now_s": now_s, "expect": expect}

def build_vectors() -> list[dict]:
    good = issue_gate_token(**BASE, secret=SECRET, now_s=NOW_S)
    payload = {**BASE, "exp": NOW_S + 120}
    ok = {"valid": True, "payload": payload}
    bad = lambda reason: {"valid": False, "reason": reason}
    return [
        _case("valid", good, ok),
        _case("valid_one_second_before_expiry", good, ok, now_s=NOW_S + 119),
        _case("expired_at_boundary", good, bad("expired"), now_s=NOW_S + 120),
        _case("expired_long_ago", issue_gate_token(**BASE, secret=SECRET, now_s=NOW_S - 1000), bad("expired")),
        _case("tampered_amount", _tamper(good, amount_paise=100), bad("bad_signature")),
        _case("tampered_terms_hash", _tamper(good, terms_hash="sha256:" + "b" * 64), bad("bad_signature")),
        _case("tampered_quote_ref", _tamper(good, quote_ref="qr_OTHER"), bad("bad_signature")),
        _case("tampered_exp_extended", _tamper(good, exp=NOW_S + 999_999), bad("bad_signature")),
        _case("wrong_secret", good, bad("bad_signature"), verify_secret=OTHER_SECRET),
        _case("malformed_no_dot", good.replace(".", ""), bad("malformed")),
        _case("malformed_three_parts", good + ".x", bad("malformed")),
        _case("malformed_empty", "", bad("malformed")),
        _case("malformed_payload_not_json", "bm90LWpzb24." + good.split(".")[1], bad("malformed")),
    ]

def render() -> str:
    return json.dumps(build_vectors(), indent=2, ensure_ascii=False) + "\n"

def main() -> None:
    VECTORS_PATH.write_text(render())
    print(f"wrote {VECTORS_PATH}")

if __name__ == "__main__":
    main()
```

- [ ] **Step 4: Emit the vectors and run the tests**

Run: `cd services/core && uv run python -m app.gate.token_vectors && uv run pytest tests/gate/test_token.py -q`
Expected: `wrote .../fixtures/gate_token_vectors.json`, then `7 passed`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/token.py services/core/app/gate/token_vectors.py services/core/tests/gate/test_token.py fixtures/gate_token_vectors.json
git commit -m "gate: HMAC gate token with issue and verify, plus shared token vectors (S06.3)"
```

---

### Task S06.2: `diff_terms` and message templates

**Files:**
- Create: `services/core/app/gate/scenarios.py`, `services/core/app/gate/diff.py`
- Create: `services/core/tests/gate/test_diff.py`

**Interfaces:**
- Consumes: `ComparableTerms`, `TermChange`, `TermDiff`, `Severity`, `Direction` from `app.contracts.gate`; `builders.comparable_terms_flagship_10l`.
- Produces:
  - `diff.diff_terms(approved, final) -> TermDiff` (pure). Rules: every row of S06 section 4, plus the decisions in "Resolved ambiguities" 5. Paths: `room_rent`, `room_rent.proportionate_deduction`, `copays[<trigger>/<age>]`, `sublimits[<category>/<basis>]`, `members[<token>].<field>`, plus the scalar field names.
  - `diff.format_rupees(paise) -> str` (Indian grouping, `₹41,830`).
  - `scenarios.apply_scenario(name, terms) -> ComparableTerms` for `match`, `room_rent_modified` (single private A/C, premium x 0.93), `port_underwriting_loading` (premium x 1.18), `version_revised` (UIN V01 to V02). Reused by the fake insurer (S06.5a).

- [ ] **Step 1: Write the failing test**

`services/core/tests/gate/test_diff.py`:

```python
import pytest
from app.contracts import builders
from app.contracts.common import lakh
from app.contracts.continuity import CreditType
from app.contracts.gate import Direction, Severity
from app.contracts.terms import (
    CopayRule, CopayTrigger, RestorationRule, RestorationTrigger, RoomRentBand, RoomRentKind, RoomRentRule, Sublimit,
    SublimitCategory)
from app.gate.diff import diff_terms, format_rupees
from app.gate.scenarios import apply_scenario

A = builders.comparable_terms_flagship_10l()
MAT, INFO = Severity.material, Severity.informational

def only(diff, path):
    (c,) = [c for c in diff.changes if c.path == path]
    return c

def room(kind, **kw):
    return RoomRentRule(proportionate_deduction=kw.pop("prop", False), bands=[RoomRentBand(si_min_paise=0, kind=kind, **kw)])

def test_match_scenario_has_no_changes():  # S06 acceptance 1
    d = diff_terms(A, apply_scenario("match", A))
    assert d.matched and d.changes == []

def test_room_rent_modified_pauses_and_shows_both_sides():  # S06 acceptance 1
    d = diff_terms(A, apply_scenario("room_rent_modified", A))
    assert not d.matched
    assert [(c.path, c.severity, c.direction) for c in d.changes] == [
        ("room_rent", MAT, Direction.worse), ("premium_paise", INFO, Direction.better)]
    assert d.changes[0].message == "Room eligibility changed: Any room → Single private A/C room"
    assert d.changes[1].message == "Premium: ₹52,000 → ₹48,360 (₹3,640 lower)"

def test_port_underwriting_loading_is_material():  # S06 acceptance 1
    d = diff_terms(A, apply_scenario("port_underwriting_loading", A))
    assert not d.matched
    c = only(d, "premium_paise")
    assert (c.severity, c.direction) == (MAT, Direction.worse) and c.message.endswith("higher)")

def test_version_revised_is_informational_only():  # S06 acceptance 1
    d = diff_terms(A, apply_scenario("version_revised", A))
    assert d.matched and len(d.changes) == 1
    assert (d.changes[0].path, d.changes[0].severity, d.changes[0].direction) == ("uin", INFO, Direction.neutral)

def test_uin_becomes_material_when_something_else_is_material():
    final = apply_scenario("port_underwriting_loading", apply_scenario("version_revised", A))
    assert only(diff_terms(A, final), "uin").severity == MAT

def test_better_only_change_still_matches_with_a_note():
    d = diff_terms(A, A.model_copy(update={"premium_paise": 4_000_000}))
    assert d.matched and [c.severity for c in d.changes] == [INFO]

@pytest.mark.parametrize("field,value", [("insurer_id", "other"), ("product_id", "other"), ("action", "port"),
                                         ("policy_type", "individual"), ("member_tokens", ["MEMBER_01"]), ("period_start", "2026-12-01")])
def test_identity_and_start_date_changes_are_material_worse(field, value):
    d = diff_terms(A, A.model_copy(update={field: value}))
    assert not d.matched and (only(d, field).direction) == Direction.worse

def test_sum_insured_and_bonus_directions():
    down = diff_terms(A, A.model_copy(update={"sum_insured_paise": lakh(5)}))
    assert not down.matched and only(down, "sum_insured_paise").message == "Sum insured: ₹10,00,000 → ₹5,00,000 (₹5,00,000 lower)"
    up = diff_terms(A, A.model_copy(update={"cumulative_bonus_paise": lakh(4)}))
    assert up.matched and only(up, "cumulative_bonus_paise").direction == Direction.better
    assert not diff_terms(A, A.model_copy(update={"cumulative_bonus_paise": 0})).matched

def test_gst_flag_change_is_informational_and_noted_on_premium():
    d = diff_terms(A, A.model_copy(update={"gst_included": False, "premium_paise": 5_400_000}))
    assert only(d, "gst_included").severity == INFO
    assert "compared on the stated totals" in only(d, "premium_paise").message and not d.matched

def test_room_rent_rank_order():
    def d(a, b):
        return diff_terms(A.model_copy(update={"room_rent": a}), A.model_copy(update={"room_rent": b}))
    any_, spa, twin, ward = (room(RoomRentKind.any_room), room(RoomRentKind.single_private_ac),
                             room(RoomRentKind.twin_sharing), room(RoomRentKind.general_ward))
    cap5k, cap3k = (room(RoomRentKind.per_day_amount, per_day_limit_paise=500_000), room(RoomRentKind.per_day_amount, per_day_limit_paise=300_000))
    same_cover = d(any_, room(RoomRentKind.no_limit))
    assert same_cover.matched and [c.severity for c in same_cover.changes] == [INFO]
    for worse_pair in ((any_, spa), (spa, twin), (twin, cap5k), (cap5k, cap3k), (cap3k, ward)):
        assert not d(*worse_pair).matched, worse_pair
        assert d(*reversed(worse_pair)).matched, worse_pair
    assert d(cap5k, cap3k).changes[0].message == "Room eligibility changed: Up to ₹5,000/day → Up to ₹3,000/day"

def test_proportionate_deduction_false_to_true_is_material():
    d = diff_terms(A, A.model_copy(update={"room_rent": room(RoomRentKind.any_room, prop=True)}))
    assert not d.matched and only(d, "room_rent.proportionate_deduction").direction == Direction.worse

def test_copay_added_or_increased_is_material_and_decrease_is_not():
    rule = lambda pct: CopayRule(percent=pct, trigger=CopayTrigger.entry_age_gte, threshold_age=61, mandatory=True, description="entry age 61+")
    with_10 = A.model_copy(update={"copays": [rule(10)]})
    added = diff_terms(A, with_10)
    assert not added.matched and only(added, "copays[entry_age_gte/61]").message == "Co-pay added: 10% (entry age 61+)"
    assert not diff_terms(with_10, A.model_copy(update={"copays": [rule(20)]})).matched
    lower = diff_terms(A.model_copy(update={"copays": [rule(20)]}), with_10)
    assert lower.matched and lower.changes[0].direction == Direction.better
    assert diff_terms(with_10, A).matched

def test_deductible_increase_is_material():
    assert not diff_terms(A, A.model_copy(update={"deductible_paise": 1_000_000})).matched
    assert diff_terms(A.model_copy(update={"deductible_paise": 1_000_000}), A).matched

def test_restoration_rank():
    def r(available=True, times=None, trigger=RestorationTrigger.partial_or_full_exhaustion):
        return RestorationRule(available=available, times=times, percent_of_base_si=100, trigger=trigger, same_illness_allowed=True)
    def d(a, b):
        return diff_terms(A.model_copy(update={"restoration": a}), A.model_copy(update={"restoration": b}))
    chain = [r(available=False), r(times=1), r(times=3), r(times=None)]
    for lo, hi in zip(chain, chain[1:]):
        assert not d(hi, lo).matched and d(lo, hi).matched
    assert not d(r(times=3), r(times=3, trigger=RestorationTrigger.from_second_claim)).matched

def test_bonus_worse_conditions():
    b = A.bonus
    for worse in (b.model_copy(update={"percent_per_year": 25}), b.model_copy(update={"cap_percent": 50})):
        assert not diff_terms(A, A.model_copy(update={"bonus": worse})).matched
    reg = A.model_copy(update={"bonus": b.model_copy(update={"regardless_of_claims": True})})
    assert diff_terms(A, reg).matched and not diff_terms(reg, A).matched

def test_sublimit_added_or_lowered_is_material():
    sub = lambda lim: Sublimit(category=SublimitCategory.cataract, limit_paise=lim, basis="per_eye", description="Cataract per eye")
    added = diff_terms(A, A.model_copy(update={"sublimits": [sub(4_000_000)]}))
    assert not added.matched and only(added, "sublimits[cataract/per_eye]").direction == Direction.worse
    base = A.model_copy(update={"sublimits": [sub(4_000_000)]})
    assert not diff_terms(base, A.model_copy(update={"sublimits": [sub(2_000_000)]})).matched
    assert diff_terms(base, A.model_copy(update={"sublimits": [sub(6_000_000)]})).matched
    assert diff_terms(base, A).matched

def test_member_waits_and_copay_increase_are_material():
    def with_member(**kw):
        ms = [m.model_copy(update=kw) if m.member_token == "MEMBER_02" else m for m in A.members]
        return A.model_copy(update={"members": ms})
    d = diff_terms(A, with_member(ped_waiting_remaining_months=48))
    assert not d.matched and only(d, "members[MEMBER_02].ped_waiting_remaining_months").message.endswith("36 months → 48 months")
    assert not diff_terms(A, with_member(copay_percent_effective=20.0)).matched
    assert not diff_terms(A, with_member(specific_waiting_remaining_months=30)).matched
    assert diff_terms(A, with_member(specific_waiting_remaining_months=12)).matched

def test_removed_credit_is_material_added_credit_is_not():
    fewer = A.model_copy(update={"credits_carried": [c for c in A.credits_carried if c != CreditType.moratorium]})
    d = diff_terms(A, fewer)
    assert not d.matched and only(d, "credits_carried").message == "Continuity credits no longer carried: moratorium"
    assert diff_terms(fewer, A).matched

def test_material_changes_are_listed_before_informational():
    final = apply_scenario("room_rent_modified", apply_scenario("version_revised", A))
    assert [c.severity for c in diff_terms(A, final).changes] == [MAT, MAT, INFO]  # room_rent, uin (material now), premium

@pytest.mark.parametrize("paise,text", [(4_183_000, "₹41,830"), (100_000_000, "₹10,00,000"), (293_000, "₹2,930"),
                                        (98_765_432_100, "₹98,76,54,321"), (50, "₹0.50"), (0, "₹0")])
def test_indian_money_format(paise, text):
    assert format_rupees(paise) == text
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd services/core && uv run pytest tests/gate/test_diff.py -q`
Expected: `ModuleNotFoundError: No module named 'app.gate.scenarios'`.

- [ ] **Step 3: Implement**

`services/core/app/gate/scenarios.py`:

```python
"""The four insurer-sim scenarios (S10 section 4) as pure mutations of the approved ComparableTerms.
Used by the in-process fake insurer and by tests; the real service applies the same mutations in TypeScript."""
from app.contracts.gate import ComparableTerms
from app.contracts.terms import RoomRentBand, RoomRentKind, RoomRentRule

SCENARIOS = ("match", "room_rent_modified", "port_underwriting_loading", "version_revised")

def apply_scenario(name: str, terms: ComparableTerms) -> ComparableTerms:
    if name == "match":
        return terms
    if name == "room_rent_modified":
        rule = RoomRentRule(proportionate_deduction=terms.room_rent.proportionate_deduction,
                            bands=[RoomRentBand(si_min_paise=0, kind=RoomRentKind.single_private_ac)])
        return terms.model_copy(update={"room_rent": rule, "premium_paise": terms.premium_paise * 93 // 100})
    if name == "port_underwriting_loading":
        return terms.model_copy(update={"premium_paise": terms.premium_paise * 118 // 100})
    if name == "version_revised":
        return terms.model_copy(update={"uin": terms.uin.replace("V012526", "V022526")})
    raise ValueError(f"unknown scenario {name}")
```

`services/core/app/gate/diff.py`:

```python
"""diff_terms (S06 section 4). Pure: no clock, no network, no LLM."""
from app.contracts.gate import ComparableTerms, Direction, Severity, TermChange, TermDiff
from app.contracts.terms import RoomRentKind, RoomRentRule, RestorationRule

MAT, INFO = Severity.material, Severity.informational
WORSE, BETTER, NEUTRAL = Direction.worse, Direction.better, Direction.neutral

def format_rupees(paise: int) -> str:
    """Indian grouping: 4183000 -> '₹41,830'; a non-zero paise part is shown: '₹41,830.50'."""
    rupees, rem = divmod(paise, 100)
    s = str(rupees)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        s = ",".join([head] + groups + [tail]) if head else ",".join(groups + [tail])
    return f"₹{s}" + (f".{rem:02d}" if rem else "")

def _pct(x: float | None) -> str:
    return "n/a" if x is None else f"{x:g}%"

_ROOM_LABEL = {
    RoomRentKind.no_limit: "No room-rent limit", RoomRentKind.any_room: "Any room",
    RoomRentKind.single_private_ac: "Single private A/C room", RoomRentKind.twin_sharing: "Twin-sharing room",
    RoomRentKind.general_ward: "General ward",
}

def _band(rule: RoomRentRule):
    return rule.bands[0]

def _room_label(rule: RoomRentRule) -> str:
    b = _band(rule)
    if b.kind == RoomRentKind.per_day_amount:
        return f"Up to {format_rupees(b.per_day_limit_paise or 0)}/day"
    if b.kind == RoomRentKind.percent_of_si:
        return f"{_pct(b.percent_of_si)} of sum insured per day"
    return _ROOM_LABEL[b.kind]

def _room_key(rule: RoomRentRule, si_paise: int) -> tuple[int, float]:
    """Higher is better (S05 5.2): no_limit = any_room > single_private_ac > twin_sharing > numeric > general_ward."""
    b = _band(rule)
    tier = {RoomRentKind.no_limit: 5, RoomRentKind.any_room: 5, RoomRentKind.single_private_ac: 4, RoomRentKind.twin_sharing: 3,
            RoomRentKind.per_day_amount: 2, RoomRentKind.percent_of_si: 2, RoomRentKind.general_ward: 1}[b.kind]
    if b.kind == RoomRentKind.per_day_amount:
        return tier, float(b.per_day_limit_paise or 0)
    if b.kind == RoomRentKind.percent_of_si:
        return tier, (b.percent_of_si or 0.0) / 100.0 * si_paise
    return tier, 0.0

def _room_shape(rule: RoomRentRule) -> tuple:
    """What the cover means at this SI; the band's own SI boundaries and the any_room / no_limit wording do not count."""
    b = _band(rule)
    kind = RoomRentKind.any_room if b.kind == RoomRentKind.no_limit else b.kind
    return kind, b.per_day_limit_paise, b.percent_of_si, b.icu_percent_of_si

_BIG = 10**6

def _restoration_rank(r: RestorationRule) -> float:
    """unavailable < times=1 < times=n < unlimited; from_second_claim ranks one step below the same count."""
    if not r.available:
        return 0.0
    base = float(_BIG if r.times is None else r.times)
    return base - 0.5 if r.trigger is not None and r.trigger.value == "from_second_claim" else base

def _restoration_label(r: RestorationRule) -> str:
    if not r.available:
        return "Not available"
    return ("Unlimited" if r.times is None else f"{r.times} time(s)") + f", {r.percent_of_base_si:g}% of base sum insured"

def _keyed(items, keyfn) -> dict:
    out: dict = {}
    for it in items:
        k = keyfn(it)
        n = 0
        while (k, n) in out:
            n += 1
        out[(k, n)] = it
    return out

def _kpath(name: str, key: tuple[tuple, int]) -> str:
    (k, n) = key
    label = "/".join(str(x) for x in k if x is not None)
    return f"{name}[{label}{'#' + str(n) if n else ''}]"

def diff_terms(approved: ComparableTerms, final: ComparableTerms) -> TermDiff:
    changes: list[TermChange] = []

    def add(path, a, f, sev, direction, message):
        changes.append(TermChange(path=path, approved=a, final=f, severity=sev, direction=direction, message=message))

    def ranked(path, a, f, message):
        """Numeric field where higher is better: any decrease is material and worse; an increase is informational and better."""
        if f < a:
            add(path, a, f, MAT, WORSE, message)
        elif f > a:
            add(path, a, f, INFO, BETTER, message)

    # identity fields: any change is material and worse
    for path, label in (("action", "Action"), ("insurer_id", "Insurer"), ("product_id", "Product"), ("policy_type", "Policy type")):
        a, f = getattr(approved, path), getattr(final, path)
        if a != f:
            a, f = getattr(a, "value", a), getattr(f, "value", f)
            add(path, a, f, MAT, WORSE, f"{label} changed: {a} → {f}")
    if approved.member_tokens != final.member_tokens:
        add("member_tokens", approved.member_tokens, final.member_tokens, MAT, WORSE,
            f"Members covered changed: {', '.join(approved.member_tokens)} → {', '.join(final.member_tokens)}")

    # money
    a, f = approved.sum_insured_paise, final.sum_insured_paise
    if a != f:
        d = format_rupees(abs(f - a))
        ranked("sum_insured_paise", a, f,
               f"Sum insured: {format_rupees(a)} → {format_rupees(f)} ({d} {'lower' if f < a else 'higher'})")
    a, f = approved.cumulative_bonus_paise, final.cumulative_bonus_paise
    if a != f:
        d = format_rupees(abs(f - a))
        ranked("cumulative_bonus_paise", a, f,
               f"Cumulative bonus: {format_rupees(a)} → {format_rupees(f)} ({d} {'lower' if f < a else 'higher'})")
    a, f = approved.premium_paise, final.premium_paise
    gst_differs = approved.gst_included != final.gst_included
    if a != f:
        d = format_rupees(abs(f - a))
        msg = f"Premium: {format_rupees(a)} → {format_rupees(f)} ({d} {'higher' if f > a else 'lower'})"
        if gst_differs:
            msg += "; GST treatment differs, compared on the stated totals"
        add("premium_paise", a, f, MAT if f > a else INFO, WORSE if f > a else BETTER, msg)
    if gst_differs:
        w = lambda flag: "including GST" if flag else "excluding GST"
        add("gst_included", approved.gst_included, final.gst_included, INFO, NEUTRAL,
            f"Premium basis changed: {w(approved.gst_included)} → {w(final.gst_included)}; premiums compared on the stated totals")

    # room rent
    ka, kf = _room_key(approved.room_rent, approved.sum_insured_paise), _room_key(final.room_rent, final.sum_insured_paise)
    if kf != ka:
        worse = kf < ka
        add("room_rent", _band(approved.room_rent).kind.value, _band(final.room_rent).kind.value, MAT if worse else INFO,
            WORSE if worse else BETTER, f"Room eligibility changed: {_room_label(approved.room_rent)} → {_room_label(final.room_rent)}")
    elif _room_shape(approved.room_rent) != _room_shape(final.room_rent):
        add("room_rent", _band(approved.room_rent).kind.value, _band(final.room_rent).kind.value, MAT, NEUTRAL,
            "Room rent details changed; review before paying")
    elif _band(approved.room_rent).kind != _band(final.room_rent).kind:  # no_limit <-> any_room are the same cover
        add("room_rent", _band(approved.room_rent).kind.value, _band(final.room_rent).kind.value, INFO, NEUTRAL,
            f"Room rent wording changed: {_room_label(approved.room_rent)} → {_room_label(final.room_rent)}")
    pa, pf = approved.room_rent.proportionate_deduction, final.room_rent.proportionate_deduction
    if pa != pf:
        add("room_rent.proportionate_deduction", pa, pf, MAT if pf else INFO, WORSE if pf else BETTER,
            "Proportionate deduction on room rent now applies" if pf else "Proportionate deduction on room rent no longer applies")

    # co-pays
    ca = _keyed(approved.copays, lambda c: (c.trigger.value, c.threshold_age))
    cf = _keyed(final.copays, lambda c: (c.trigger.value, c.threshold_age))
    for key in list(ca) + [k for k in cf if k not in ca]:
        path = _kpath("copays", key)
        a, f = ca.get(key), cf.get(key)
        if a is None:
            add(path, None, f.percent, MAT, WORSE, f"Co-pay added: {_pct(f.percent)} ({f.description})")
        elif f is None:
            add(path, a.percent, None, INFO, BETTER, f"Co-pay removed: {_pct(a.percent)} ({a.description})")
        elif f.percent != a.percent:
            up = f.percent > a.percent
            add(path, a.percent, f.percent, MAT if up else INFO, WORSE if up else BETTER,
                f"Co-pay ({a.description}): {_pct(a.percent)} → {_pct(f.percent)}")
        elif f.mandatory != a.mandatory:
            add(path, a.mandatory, f.mandatory, MAT, NEUTRAL, f"Co-pay ({a.description}) mandatory flag changed; review before paying")

    # deductible
    a, f = approved.deductible_paise, final.deductible_paise
    if a != f:
        up = f > a
        add("deductible_paise", a, f, MAT if up else INFO, WORSE if up else BETTER,
            f"Deductible: {format_rupees(a)} → {format_rupees(f)}")

    # restoration
    ra, rf = approved.restoration, final.restoration
    if ra != rf:
        qa, qf = _restoration_rank(ra), _restoration_rank(rf)
        msg = f"Restoration changed: {_restoration_label(ra)} → {_restoration_label(rf)}"
        if qf < qa:
            add("restoration", ra.model_dump(mode="json"), rf.model_dump(mode="json"), MAT, WORSE, msg)
        elif qf > qa:
            add("restoration", ra.model_dump(mode="json"), rf.model_dump(mode="json"), INFO, BETTER, msg)
        else:
            add("restoration", ra.model_dump(mode="json"), rf.model_dump(mode="json"), MAT, NEUTRAL, msg + "; review before paying")

    # bonus
    ba, bf = approved.bonus, final.bonus
    if ba != bf:
        worse = ((bf.percent_per_year or 0) < (ba.percent_per_year or 0) or (bf.cap_percent or 0) < (ba.cap_percent or 0)
                 or (ba.regardless_of_claims and not bf.regardless_of_claims))
        better = ((bf.percent_per_year or 0) > (ba.percent_per_year or 0) or (bf.cap_percent or 0) > (ba.cap_percent or 0)
                  or (bf.regardless_of_claims and not ba.regardless_of_claims))
        msg = (f"Bonus changed: {_pct(ba.percent_per_year)} per year, cap {_pct(ba.cap_percent)}"
               f"{'' if ba.regardless_of_claims else ', reduced by claims'} → {_pct(bf.percent_per_year)} per year, "
               f"cap {_pct(bf.cap_percent)}{'' if bf.regardless_of_claims else ', reduced by claims'}")
        args = ("bonus", ba.model_dump(mode="json"), bf.model_dump(mode="json"))
        if worse:
            add(*args, MAT, WORSE, msg)
        elif better:
            add(*args, INFO, BETTER, msg)
        else:
            add(*args, MAT, NEUTRAL, msg + "; review before paying")

    # sublimits
    sa = _keyed(approved.sublimits, lambda s: (s.category.value, s.basis))
    sf = _keyed(final.sublimits, lambda s: (s.category.value, s.basis))
    for key in list(sa) + [k for k in sf if k not in sa]:
        path = _kpath("sublimits", key)
        a, f = sa.get(key), sf.get(key)
        if a is None:
            add(path, None, f.model_dump(mode="json"), MAT, WORSE, f"Sub-limit added: {f.description}")
        elif f is None:
            add(path, a.model_dump(mode="json"), None, INFO, BETTER, f"Sub-limit removed: {a.description}")
        elif (a.limit_paise, a.percent_of_si) != (f.limit_paise, f.percent_of_si):
            lower = ((f.limit_paise is not None and a.limit_paise is not None and f.limit_paise < a.limit_paise)
                     or (f.percent_of_si is not None and a.percent_of_si is not None and f.percent_of_si < a.percent_of_si))
            higher = ((f.limit_paise is not None and a.limit_paise is not None and f.limit_paise > a.limit_paise)
                      or (f.percent_of_si is not None and a.percent_of_si is not None and f.percent_of_si > a.percent_of_si))
            sev, d = (MAT, WORSE) if lower else (INFO, BETTER) if higher else (MAT, NEUTRAL)
            add(path, a.model_dump(mode="json"), f.model_dump(mode="json"), sev, d, f"Sub-limit changed: {a.description}")

    # members
    ma = {m.member_token: m for m in approved.members}
    mf = {m.member_token: m for m in final.members}
    for tok in sorted(set(ma) & set(mf)):
        for field, label in (("copay_percent_effective", "Co-pay"), ("ped_waiting_remaining_months", "Pre-existing waiting period remaining"),
                             ("specific_waiting_remaining_months", "Specific waiting period remaining")):
            a, f = getattr(ma[tok], field), getattr(mf[tok], field)
            if a != f:
                fmt = _pct if field == "copay_percent_effective" else (lambda v: f"{v} months")
                add(f"members[{tok}].{field}", a, f, MAT if f > a else INFO, WORSE if f > a else BETTER,
                    f"{label} for {tok}: {fmt(a)} → {fmt(f)}")

    # continuity credits
    lost = sorted(set(c.value for c in approved.credits_carried) - set(c.value for c in final.credits_carried))
    gained = sorted(set(c.value for c in final.credits_carried) - set(c.value for c in approved.credits_carried))
    if lost:
        add("credits_carried", [c.value for c in approved.credits_carried], [c.value for c in final.credits_carried], MAT, WORSE,
            "Continuity credits no longer carried: " + ", ".join(lost))
    elif gained:
        add("credits_carried", [c.value for c in approved.credits_carried], [c.value for c in final.credits_carried], INFO, BETTER,
            "Additional continuity credits carried: " + ", ".join(gained))

    if approved.period_start != final.period_start:
        add("period_start", approved.period_start, final.period_start, MAT, WORSE,
            f"Policy start date changed: {approved.period_start} → {final.period_start}")

    # uin: material only if something else is material (a bare version revision is informational)
    if approved.uin != final.uin:
        other_material = any(c.severity == MAT for c in changes)
        add("uin", approved.uin, final.uin, MAT if other_material else INFO, NEUTRAL,
            f"Policy version (UIN) changed: {approved.uin} → {final.uin}")

    changes.sort(key=lambda c: c.severity != MAT)  # material first; stable within each group
    return TermDiff(matched=not any(c.severity == MAT for c in changes), changes=changes)
```

- [ ] **Step 4: Run the tests**

Run: `cd services/core && uv run pytest tests/gate/test_diff.py -q`
Expected: `30 passed`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/scenarios.py services/core/app/gate/diff.py services/core/tests/gate/test_diff.py
git commit -m "gate: diff_terms with severity and direction rules, Indian money messages (S06.2)"
```

---

### Task S06.4: Approval creation (eligibility, unknowns, policyholder confirmation)

**Files:**
- Modify: `services/core/app/gate/snapshot.py`
- Create: `services/core/tests/gate/test_approval.py`

**Interfaces:**
- Consumes: `build_comparable_terms` (S06.1), `errors.*`, `ids.new_id`, `VerificationTask`, `Evidence`, `SourceType`.
- Produces:
  - `snapshot.create_approval(rec, candidate_id, approved_by_member_token, acknowledged_unknowns, now, policyholder_member_token, policyholder_confirmation, policy, registry, *, verification=None, supersedes_approval_id=None) -> ApprovalSnapshot`. Raises `CandidateNotEligible`, `UnacknowledgedUnknowns` (with `.codes`), `PolicyholderNotConfirmed`. `max_payable_paise = terms.premium_paise` with no tolerance.
  - `snapshot.approval_expiry(approved_at, period_start) -> str`: approved_at + 72 h, not later than period_start + 30 days grace, end of day.
  - Constants `APPROVAL_TTL`, `GRACE_DAYS`, `MIN_CONFIRMATION_CONFIDENCE`.

- [ ] **Step 1: Write the failing test**

`services/core/tests/gate/test_approval.py`:

```python
import pytest
from app.contracts import builders
from app.contracts.common import SourceType
from app.contracts.continuity import Unknown
from app.contracts.hashing import terms_hash
from app.gate.errors import CandidateNotEligible, PolicyholderNotConfirmed, UnacknowledgedUnknowns
from app.gate.fixture_registry import FixtureRegistry
from app.gate.snapshot import approval_expiry, create_approval

NOW = "2026-09-25T10:00:00.000000Z"
ACK = ["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"]

def make(rec=None, *, by="MEMBER_01", ack=ACK, evidence=None, task=None, candidate="cand_FIXTURE_MIG"):
    return create_approval(rec or builders.recommendation_a(), candidate, by, ack, NOW, "MEMBER_01", evidence,
                           builders.policy_record_a(), FixtureRegistry(), verification=task)

def voice(outcome="confirmed", confidence=0.9):
    task = builders.verification_task().model_copy(update={"outcome": outcome, "confidence": confidence})
    ev = builders.evidence("ev_VOICE_1", SourceType.household_communication).model_copy(update={"confidence": confidence})
    return ev, task

def test_snapshot_binds_the_built_terms_and_premium_cap():
    a = make()
    assert a.terms_hash == terms_hash(a.terms) and a.max_payable_paise == a.terms.premium_paise == 5_200_000
    assert a.approval_id.startswith("apr_") and a.supersedes_approval_id is None
    assert a.approved_at == NOW and a.expires_at == "2026-09-28T10:00:00.000000Z"
    assert a.acknowledged_unknowns == ACK and a.policyholder_confirmation_evidence_id is None

def test_expiry_never_passes_the_renewal_grace_period():
    assert approval_expiry("2026-12-01T20:00:00.000000Z", "2026-11-01") == "2026-12-01T23:59:59.000000Z"

def test_ineligible_candidate_is_refused():
    rec = builders.recommendation_a()
    rec.candidates[0] = rec.candidates[0].model_copy(update={"eligible": False, "ineligible_reasons": ["fails c_min_si"]})
    with pytest.raises(CandidateNotEligible):
        make(rec)
    with pytest.raises(CandidateNotEligible):
        make(candidate="cand_NOPE")

def test_unacknowledged_unknown_is_refused():  # S06 acceptance 7
    rec = builders.recommendation_a()
    cand = rec.candidates[0]
    cand.continuity.unknowns.append(Unknown(code="TARGET_UNDERWRITING", description="Insurer may underwrite", resolvable_by="insurer_call"))
    with pytest.raises(UnacknowledgedUnknowns) as e:
        make(rec)
    assert e.value.codes == ["TARGET_UNDERWRITING"]
    assert make(rec, ack=ACK + ["TARGET_UNDERWRITING"]).acknowledged_unknowns[-1] == "TARGET_UNDERWRITING"

def test_non_policyholder_without_confirmation_is_refused():  # S06 acceptance 9
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03")

def test_declined_voice_evidence_is_refused():  # S06 acceptance 9
    ev, task = voice("declined")
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03", evidence=ev, task=task)

@pytest.mark.parametrize("update", [{"confidence": 0.79}, {"candidate_id": "cand_OTHER"}, {"callee_member_token": "MEMBER_02"},
                                    {"evidence_id": "ev_OTHER"}, {"status": "failed"}])
def test_weak_or_mismatched_voice_evidence_is_refused(update):
    ev, task = voice()
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03", evidence=ev, task=task.model_copy(update=update))

def test_voice_evidence_without_its_task_is_refused():
    ev, _ = voice()
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03", evidence=ev)

def test_confirmed_voice_evidence_is_attached():  # S06 acceptance 9
    ev, task = voice()
    assert make(by="MEMBER_03", evidence=ev, task=task).policyholder_confirmation_evidence_id == "ev_VOICE_1"

def test_in_person_checkbox_fallback_is_attached():  # S06 acceptance 9
    ev = builders.evidence("ev_INPERSON_1", SourceType.user_input)
    assert make(by="MEMBER_03", evidence=ev).policyholder_confirmation_evidence_id == "ev_INPERSON_1"

def test_other_evidence_types_do_not_count():
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03", evidence=builders.evidence("ev_X", SourceType.official_cis))

def test_policyholder_needs_no_confirmation():  # S06 acceptance 9
    assert make(by="MEMBER_01").policyholder_confirmation_evidence_id is None
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd services/core && uv run pytest tests/gate/test_approval.py -q`
Expected: `ImportError: cannot import name 'approval_expiry' from 'app.gate.snapshot'`.

- [ ] **Step 3: Implement**

In `services/core/app/gate/snapshot.py`, replace everything above `class CorpusRegistry(Protocol):` (the docstring and imports) with:

```python
"""ComparableTerms construction (S06 section 3). Pure: no clock, no network."""
from datetime import datetime, timedelta, timezone
from typing import Protocol
from app.contracts.common import Evidence, Model, Paise, SourceType
from app.contracts.continuity import Action, ContinuityReport, CreditType
from app.contracts.corpus import ProductVersion, QuoteSnapshot
from app.contracts.decision import Candidate, Recommendation
from app.contracts.gate import ApprovalSnapshot, ComparableTerms, MemberTerms
from app.contracts.hashing import terms_hash
from app.contracts.memory import PolicyRecord
from app.contracts.terms import CopayRule, CopayTrigger, PolicyTerms, PolicyType, RoomRentRule, Sublimit
from app.contracts.verification import VerificationTask
from app.gate.errors import CandidateNotEligible, PolicyholderNotConfirmed, TermsNotVerified, UnacknowledgedUnknowns
from app.ids import new_id

APPROVAL_TTL = timedelta(hours=72)
GRACE_DAYS = 30
MIN_CONFIRMATION_CONFIDENCE = 0.8
_TS_FORMAT = "%Y-%m-%dT%H:%M:%S.%fZ"
```

Then append to the end of the file:

```python
def _parse_ts(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)

def approval_expiry(approved_at: str, period_start: str) -> str:
    """approved_at + 72h, and not later than the end of the renewal grace period (period_start + 30 days)."""
    grace_end = datetime.fromisoformat(period_start).replace(tzinfo=timezone.utc) + timedelta(days=GRACE_DAYS, hours=23, minutes=59, seconds=59)
    return min(_parse_ts(approved_at) + APPROVAL_TTL, grace_end).strftime(_TS_FORMAT)

def _confirms(evidence: Evidence, task: VerificationTask | None, rec: Recommendation, candidate_id: str, holder: str) -> bool:
    if evidence.source_type == SourceType.user_input:  # the in-app "confirmed in person" checkbox
        return True
    if evidence.source_type != SourceType.household_communication or task is None:
        return False
    return (task.status == "completed" and task.outcome == "confirmed" and task.evidence_id == evidence.id
            and task.recommendation_id == rec.recommendation_id and task.candidate_id == candidate_id
            and task.callee_member_token == holder
            and (task.confidence or 0.0) >= MIN_CONFIRMATION_CONFIDENCE and evidence.confidence >= MIN_CONFIRMATION_CONFIDENCE)

def create_approval(rec: Recommendation, candidate_id: str, approved_by_member_token: str, acknowledged_unknowns: list[str], now: str,
                    policyholder_member_token: str, policyholder_confirmation: Evidence | None, policy: PolicyRecord,
                    registry: CorpusRegistry, *, verification: VerificationTask | None = None,
                    supersedes_approval_id: str | None = None) -> ApprovalSnapshot:
    cand = next((c for c in rec.candidates if c.candidate_id == candidate_id), None)
    if cand is None or not cand.eligible:
        raise CandidateNotEligible(f"candidate {candidate_id} is not eligible: " + "; ".join(cand.ineligible_reasons if cand else ["not found"]))
    missing = sorted({u.code for u in cand.continuity.unknowns} - set(acknowledged_unknowns))
    if missing:
        raise UnacknowledgedUnknowns(missing)
    evidence_id = None
    if approved_by_member_token != policyholder_member_token:
        if policyholder_confirmation is None or not _confirms(policyholder_confirmation, verification, rec, candidate_id, policyholder_member_token):
            raise PolicyholderNotConfirmed(f"{approved_by_member_token} is not the policyholder; a confirmation from {policyholder_member_token} is required")
        evidence_id = policyholder_confirmation.id
    terms = build_comparable_terms(rec, candidate_id, policy, registry)
    return ApprovalSnapshot(
        approval_id=new_id("apr"), recommendation_id=rec.recommendation_id, candidate_id=candidate_id, household_id=rec.household_id,
        terms=terms, terms_hash=terms_hash(terms), acknowledged_unknowns=sorted(set(acknowledged_unknowns)),
        max_payable_paise=terms.premium_paise, approved_by_member_token=approved_by_member_token, approved_at=now,
        expires_at=approval_expiry(now, terms.period_start), supersedes_approval_id=supersedes_approval_id,
        policyholder_confirmation_evidence_id=evidence_id)
```

- [ ] **Step 4: Run the tests**

Run: `cd services/core && uv run pytest tests/gate/test_approval.py tests/gate/test_snapshot_build.py -q`
Expected: `24 passed` (16 new, 8 from S06.1).

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/snapshot.py services/core/tests/gate/test_approval.py
git commit -m "gate: approval creation with eligibility, unknown acknowledgement and policyholder confirmation (S06.4)"
```

---

### Task S06.5a: Typed clients and in-process fakes

**Files:**
- Modify: `services/core/pyproject.toml`, `services/core/uv.lock` (httpx becomes a runtime dependency)
- Create: `services/core/app/gate/clients.py`, `services/core/app/gate/fakes.py`
- Create: `services/core/tests/gate/conftest.py`, `services/core/tests/gate/test_clients.py`

**Interfaces:**
- Consumes: `FinalTerms`, `Receipt`, `ApprovalSnapshot`, `token.verify_gate_token`, `scenarios.apply_scenario`, `hashing.terms_hash`.
- Produces (seams from the interfaces sheet 4.1 and 4.2):
  - `clients.ApiError(status, code, message, details)`; `QuoteRequest.for_approval(approval, persona_id)`; wire models `ConsentCreated`, `ConsentStatus`, `Mandate`, `ExecuteRequest`, `Issuance`.
  - `PaymentsClient(base_url, transport=None)`: `create_consent`, `get_consent`, `create_mandate`, `get_mandate`, `execute` (200 or 202 both parse to `Receipt`), `get_payment`.
  - `InsurerSimClient(base_url, transport=None)`: `create_proposal`, `get_final_terms`, `renewal_quote`, `get_issuance` (404 gives `None`), `set_scenario`.
  - `fakes.FakeInsurerSim`, `fakes.FakePayments` (modes `mock` and `fallback_checkout`; verifies the gate token itself and answers 403 `GATE_TOKEN_INVALID` with no receipt; same idempotency key returns the same Receipt), `fakes.make_fakes(mode, scenario, **kw)`. Both fakes count calls (`FakePayments.execute_calls`, `FakeInsurerSim.final_terms_calls`) so tests can prove what was not called.

- [ ] **Step 1: Write the failing tests**

`services/core/tests/gate/conftest.py`:

```python
import pytest

@pytest.fixture(autouse=True)
def gate_secret(monkeypatch):
    monkeypatch.setenv("GATE_HMAC_SECRET", "unit-test-gate-secret")
```

`services/core/tests/gate/test_clients.py`:

```python
import httpx
import pytest
from app.contracts import builders
from app.gate.clients import ApiError, ExecuteRequest, PaymentsClient, QuoteRequest
from app.gate.fakes import make_fakes
from app.gate.token import issue_gate_token

HASH = "sha256:" + "d" * 64

def exec_req(key="k1", amount=5_200_000, token_amount=None, quote_ref="qr_prop_1"):
    tok = issue_gate_token("apr_C1", HASH, quote_ref, amount if token_amount is None else token_amount)
    return ExecuteRequest(approval_id="apr_C1", gate_token=tok, quote_ref=quote_ref, pay_url="http://localhost:8200/v1/quotes/x/pay",
                          amount_paise=amount, terms_hash=HASH, idempotency_key=key)

def quote_request():
    return QuoteRequest.for_approval(builders.approval_a(), "persona_a")

def test_consent_and_mandate_round_trip():
    pay, _ = make_fakes()
    c = pay.client()
    consent = c.create_consent("apr_C1", 5_200_000, HASH, "2026-09-28T10:00:00.000000Z", "http://localhost:3000/return")
    assert (consent.consent_id, consent.status, consent.terms_binding) == ("consent_FAKE1", "pending", "local")
    assert pay.consent_requests[0]["max_txn_paise"] == 5_200_000 and pay.consent_requests[0]["terms_hash"] == HASH
    assert c.get_consent(consent.consent_id).status == "granted"
    assert c.create_mandate("apr_C1", consent.consent_id, 5_200_000).status == "pending"
    assert c.get_mandate("mandate_FAKE1").status == "active"

def test_mandate_over_rail_cap_is_a_typed_error():
    pay, _ = make_fakes()
    with pytest.raises(ApiError) as e:
        pay.client().create_mandate("apr_C1", "consent_FAKE1", 10_000_001)
    assert (e.value.status, e.value.code) == (422, "AMOUNT_EXCEEDS_RAIL_CAP")

def test_fallback_checkout_mandate_is_a_no_op_that_is_active():
    pay, _ = make_fakes("fallback_checkout")
    m = pay.client().create_mandate("apr_C1", "consent_FAKE1", 5_200_000)
    assert (m.mandate_id, m.rail, m.status) == ("checkout", "CHECKOUT", "active")

def test_execute_mock_returns_a_succeeded_receipt_and_replays_by_idempotency_key():
    pay, sim = make_fakes()
    sim.quotes["qr_prop_1"] = builders.final_terms_match_a().model_copy(update={"terms_hash": HASH, "quote_ref": "qr_prop_1"})
    r1 = pay.client().execute(exec_req())
    r2 = pay.client().execute(exec_req())
    assert r1.status == "succeeded" and r1.mode == "mock" and r1 == r2 and len(pay.receipts) == 1

def test_execute_fallback_checkout_is_pending_with_a_checkout_url_then_polls_to_succeeded():
    pay, sim = make_fakes("fallback_checkout", checkout_polls_pending=1)
    sim.quotes["qr_prop_1"] = builders.final_terms_match_a().model_copy(update={"terms_hash": HASH, "quote_ref": "qr_prop_1"})
    c = pay.client()
    r = c.execute(exec_req())
    assert (r.status, r.mode, r.checkout_url, r.pine_order_id) == ("pending", "fallback_checkout", "https://checkout.fake/1", "ord_FAKE0001")
    assert c.get_payment(r.payment_id).status == "pending"
    assert c.get_payment(r.payment_id).status == "succeeded"
    assert "qr_prop_1" in sim.issuances

def test_execute_with_a_tampered_or_mismatched_token_is_403():
    pay, _ = make_fakes()
    with pytest.raises(ApiError) as e:
        pay.client().execute(exec_req(amount=5_200_000, token_amount=100))
    assert (e.value.status, e.value.code) == (403, "GATE_TOKEN_INVALID")
    bad = exec_req().model_copy(update={"gate_token": "nope"})
    with pytest.raises(ApiError) as e:
        pay.client().execute(bad)
    assert e.value.code == "GATE_TOKEN_INVALID" and pay.receipts == {}

def test_insurer_sim_proposal_final_terms_and_issuance():
    _, sim = make_fakes(scenario="room_rent_modified")
    c = sim.client()
    pid = c.create_proposal(quote_request())
    final = c.get_final_terms(pid)
    assert final.quote_ref == "qr_prop_1" and final.terms.premium_paise == 4_836_000 and sim.final_terms_calls == 1
    assert c.get_issuance(final.quote_ref) is None
    sim.issue(final.quote_ref, final.terms_hash, "pay_1")
    assert c.get_issuance(final.quote_ref).simulated_policy_ref == "SIM-POL-0001"

def test_insurer_sim_renewal_quote_and_unknown_proposal():
    _, sim = make_fakes()
    c = sim.client()
    assert c.renewal_quote(quote_request()).terms.premium_paise == 5_200_000
    with pytest.raises(ApiError) as e:
        c.get_final_terms("prop_missing")
    assert e.value.code == "PROPOSAL_NOT_FOUND"

def test_issue_rejects_wrong_hash_and_a_second_payment_ref():
    _, sim = make_fakes()
    final = sim.client().get_final_terms(sim.client().create_proposal(quote_request()))
    assert sim.issue(final.quote_ref, "sha256:wrong", "p1").status_code == 409
    assert sim.issue(final.quote_ref, final.terms_hash, "p1").status_code == 200
    assert sim.issue(final.quote_ref, final.terms_hash, "p1").status_code == 200  # idempotent replay
    assert sim.issue(final.quote_ref, final.terms_hash, "p2").status_code == 409

def test_non_envelope_errors_still_raise_api_error():
    client = PaymentsClient("http://x.test", transport=httpx.MockTransport(lambda r: httpx.Response(502, text="bad gateway")))
    with pytest.raises(ApiError) as e:
        client.get_consent("c")
    assert (e.value.status, e.value.code) == (502, "HTTP_ERROR")
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd services/core && uv run pytest tests/gate/test_clients.py -q`
Expected: `ModuleNotFoundError: No module named 'app.gate.clients'`.

- [ ] **Step 3: Implement**

In `services/core/pyproject.toml` add `"httpx>=0.27",` to `dependencies` (after `"python-ulid>=2.7",`), then run `cd services/core && uv lock`.

`services/core/app/gate/clients.py`:

```python
"""Typed httpx clients for payments (:8100) and insurer-sim (:8200). Seams are fixed in docs/plans/sections/rail-slice-interfaces.md section 4."""
from typing import Literal
import httpx
from pydantic import BaseModel, ConfigDict
from app.contracts.continuity import Action
from app.contracts.gate import ApprovalSnapshot, FinalTerms, Receipt

class ApiError(Exception):
    """A non-2xx reply carrying the shared error envelope {"error": {code, message, details}}."""
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code, self.message, self.details = status, code, message, details or {}

class Wire(BaseModel):
    model_config = ConfigDict(extra="ignore")  # tolerate fields the other service adds

class ConsentCreated(Wire):
    consent_id: str
    consent_url: str | None = None
    status: Literal["pending", "granted", "denied", "expired"] = "pending"
    terms_binding: str | None = None

class ConsentStatus(Wire):
    consent_id: str
    status: Literal["pending", "granted", "denied", "expired"]
    terms_binding: str | None = None

class Mandate(Wire):
    mandate_id: str
    rail: str | None = None
    status: Literal["pending", "active", "failed", "expired"]

class ExecuteRequest(Wire):
    approval_id: str
    gate_token: str
    quote_ref: str
    pay_url: str
    amount_paise: int
    terms_hash: str
    idempotency_key: str

class Issuance(Wire):
    simulated_policy_ref: str
    period_start: str
    period_end: str
    product_id: str
    uin: str
    sum_insured_paise: int
    premium_paise: int

class QuoteRequest(Wire):
    """What insurer-sim needs to rebuild final terms. `context` is the approved ComparableTerms (S10 section 2)."""
    action: Action
    product_id: str
    sum_insured_paise: int
    member_tokens: list[str]
    persona_id: str
    period_start: str
    context: dict
    policy_token: str | None = None

    @classmethod
    def for_approval(cls, approval: ApprovalSnapshot, persona_id: str, policy_token: str | None = None) -> "QuoteRequest":
        t = approval.terms
        return cls(action=t.action, product_id=t.product_id, sum_insured_paise=t.sum_insured_paise, member_tokens=t.member_tokens,
                   persona_id=persona_id, period_start=t.period_start, context=t.model_dump(mode="json"), policy_token=policy_token)

    def proposal_body(self) -> dict:
        return self.model_dump(mode="json", exclude={"policy_token"})

    def renewal_body(self) -> dict:
        return self.model_dump(mode="json", exclude={"action"})

def _raise_for_error(resp: httpx.Response) -> None:
    if resp.is_success:
        return
    try:
        err = resp.json()["error"]
        raise ApiError(resp.status_code, err["code"], err.get("message", ""), err.get("details"))
    except (ValueError, KeyError, TypeError):
        raise ApiError(resp.status_code, "HTTP_ERROR", resp.text[:200]) from None

class _Base:
    def __init__(self, base_url: str, *, transport: httpx.BaseTransport | None = None, timeout: float = 15.0):
        self._http = httpx.Client(base_url=base_url, transport=transport, timeout=timeout)

    def _call(self, method: str, path: str, body: dict | None = None) -> httpx.Response:
        resp = self._http.request(method, path, json=body)
        _raise_for_error(resp)
        return resp

    def close(self) -> None:
        self._http.close()

class PaymentsClient(_Base):
    def __init__(self, base_url: str = "http://localhost:8100", **kw):
        super().__init__(base_url, **kw)

    def create_consent(self, approval_id: str, max_txn_paise: int, terms_hash: str, expires_at: str, return_url: str) -> ConsentCreated:
        body = dict(approval_id=approval_id, max_txn_paise=max_txn_paise, terms_hash=terms_hash, expires_at=expires_at, return_url=return_url)
        return ConsentCreated.model_validate(self._call("POST", "/consents", body).json())

    def get_consent(self, consent_id: str) -> ConsentStatus:
        return ConsentStatus.model_validate(self._call("GET", f"/consents/{consent_id}").json())

    def create_mandate(self, approval_id: str, consent_id: str, amount_paise: int) -> Mandate:
        body = dict(approval_id=approval_id, consent_id=consent_id, amount_paise=amount_paise)
        return Mandate.model_validate(self._call("POST", "/mandates", body).json())

    def get_mandate(self, mandate_id: str) -> Mandate:
        return Mandate.model_validate(self._call("GET", f"/mandates/{mandate_id}").json())

    def execute(self, req: ExecuteRequest) -> Receipt:
        """200 (mock, sandbox) or 202 (fallback_checkout, status pending) both carry a Receipt."""
        return Receipt.model_validate(self._call("POST", "/payments/execute", req.model_dump(mode="json")).json())

    def get_payment(self, payment_id: str) -> Receipt:
        return Receipt.model_validate(self._call("GET", f"/payments/{payment_id}").json())

class InsurerSimClient(_Base):
    def __init__(self, base_url: str = "http://localhost:8200", **kw):
        super().__init__(base_url, **kw)

    def create_proposal(self, req: QuoteRequest) -> str:
        return self._call("POST", "/v1/proposals", req.proposal_body()).json()["proposal_id"]

    def get_final_terms(self, proposal_id: str) -> FinalTerms:
        return FinalTerms.model_validate(self._call("GET", f"/v1/proposals/{proposal_id}/final-terms").json())

    def renewal_quote(self, req: QuoteRequest) -> FinalTerms:
        return FinalTerms.model_validate(self._call("POST", "/v1/renewal-quotes", req.renewal_body()).json())

    def get_issuance(self, quote_ref: str) -> Issuance | None:
        resp = self._http.get(f"/v1/quotes/{quote_ref}/issuance")
        if resp.status_code == 404:
            return None
        _raise_for_error(resp)
        body = resp.json()
        return Issuance.model_validate(body.get("issuance", body))

    def set_scenario(self, scenario: str) -> None:
        """Operator control; the real service only answers when DEMO_MODE=1."""
        self._call("PUT", "/v1/_scenario", {"scenario": scenario})
```

`services/core/app/gate/fakes.py`:

```python
"""In-process fakes of payments (:8100) and insurer-sim (:8200) behind httpx.MockTransport.
Used by the unit tests and by `python -m app.gate demo` without --live. They follow the seams in
docs/plans/sections/rail-slice-interfaces.md section 4 and count every call so tests can prove what was NOT called."""
import json
from datetime import date, timedelta
import httpx
from app.clock import now_iso
from app.contracts.gate import ComparableTerms, FinalTerms, Receipt
from app.contracts.hashing import terms_hash
from app.gate.clients import InsurerSimClient, PaymentsClient
from app.gate.errors import GateTokenInvalid
from app.gate.scenarios import apply_scenario
from app.gate.token import verify_gate_token

RAIL_CAP_PAISE = 10_000_000  # Rs 1 lakh

def _reply(status: int, body: dict) -> httpx.Response:
    return httpx.Response(status, json=body)

def _error(status: int, code: str, message: str = "") -> httpx.Response:
    return _reply(status, {"error": {"code": code, "message": message or code, "details": {}}})

class FakeInsurerSim:
    def __init__(self, scenario: str = "match"):
        self.scenario = scenario
        self.proposals: dict[str, dict] = {}
        self.quotes: dict[str, FinalTerms] = {}
        self.issuances: dict[str, dict] = {}
        self.final_terms_calls = 0
        self.tamper = None  # optional hook: FinalTerms -> FinalTerms applied to each final-terms reply (tests only)
        self.gate = None  # optional hook: called with "final_terms" before each final-terms reply (used to block in concurrency tests)

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def client(self) -> InsurerSimClient:
        return InsurerSimClient("http://sim.test", transport=self.transport())

    def _final(self, context: dict, key: str) -> FinalTerms:
        terms = apply_scenario(self.scenario, ComparableTerms.model_validate(context))
        ref = f"qr_{key}"
        final = FinalTerms(quote_ref=ref, terms=terms, terms_hash=terms_hash(terms), fetched_at=now_iso(),
                           pay_url=f"http://localhost:8200/v1/quotes/{ref}/pay")
        self.quotes[ref] = final
        return final

    def issue(self, quote_ref: str, hash_: str, payment_ref: str) -> httpx.Response:
        final = self.quotes.get(quote_ref)
        if final is None:
            return _error(404, "QUOTE_NOT_FOUND")
        if final.terms_hash != hash_:
            return _error(409, "TERMS_HASH_MISMATCH")
        existing = self.issuances.get(quote_ref)
        if existing and existing["payment_ref"] != payment_ref:
            return _error(409, "ALREADY_ISSUED")
        t = final.terms
        start = date.fromisoformat(t.period_start)
        issuance = {"simulated_policy_ref": "SIM-POL-0001", "period_start": t.period_start,
                    "period_end": (start.replace(year=start.year + 1) - timedelta(days=1)).isoformat(), "product_id": t.product_id,
                    "uin": t.uin, "sum_insured_paise": t.sum_insured_paise, "premium_paise": t.premium_paise, "payment_ref": payment_ref}
        self.issuances[quote_ref] = issuance
        return _reply(200, {"issuance": {k: v for k, v in issuance.items() if k != "payment_ref"}})

    def handle(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        body = json.loads(request.content) if request.content else {}
        if method == "POST" and path == "/v1/proposals":
            pid = f"prop_{len(self.proposals) + 1}"
            self.proposals[pid] = body
            return _reply(200, {"proposal_id": pid})
        if method == "GET" and path.startswith("/v1/proposals/") and path.endswith("/final-terms"):
            pid = path.split("/")[3]
            if pid not in self.proposals:
                return _error(404, "PROPOSAL_NOT_FOUND")
            if self.gate:
                self.gate("final_terms")
            self.final_terms_calls += 1
            final = self._final(self.proposals[pid]["context"], pid)
            return _reply(200, (self.tamper(final) if self.tamper else final).model_dump(mode="json"))
        if method == "POST" and path == "/v1/renewal-quotes":
            self.final_terms_calls += 1
            return _reply(200, self._final(body["context"], f"renew_{self.final_terms_calls}").model_dump(mode="json"))
        if method == "PUT" and path == "/v1/_scenario":
            self.scenario = body["scenario"]
            return _reply(200, {"scenario": self.scenario})
        if method == "POST" and path.startswith("/v1/quotes/") and path.endswith("/issue"):
            return self.issue(path.split("/")[3], body["terms_hash"], body["payment_ref"])
        if method == "GET" and path.startswith("/v1/quotes/") and path.endswith("/issuance"):
            stored = self.issuances.get(path.split("/")[3])
            if stored is None:
                return _error(404, "NOT_ISSUED")
            return _reply(200, {"issuance": {k: v for k, v in stored.items() if k != "payment_ref"}})
        return _error(404, "NOT_FOUND", f"{method} {path}")

class FakePayments:
    """mode 'mock' (200 Receipt) or 'fallback_checkout' (202 pending Receipt, then polling)."""
    def __init__(self, sim: FakeInsurerSim, mode: str = "mock", *, consent_grant_after_polls: int = 1, mandate_active_after_polls: int = 1,
                 fail_executes: int = 0, checkout_polls_pending: int = 2, checkout_outcome: str = "succeeded"):
        self.sim, self.mode = sim, mode
        self.consent_grant_after_polls, self.mandate_active_after_polls = consent_grant_after_polls, mandate_active_after_polls
        self.fail_executes, self.checkout_polls_pending, self.checkout_outcome = fail_executes, checkout_polls_pending, checkout_outcome
        self.calls: list[tuple[str, str]] = []
        self.consent_polls = self.mandate_polls = 0
        self.receipts: dict[str, Receipt] = {}
        self.by_key: dict[str, str] = {}
        self.poll_counts: dict[str, int] = {}
        self.pending_terms: dict[str, tuple[str, str]] = {}  # payment_id -> (quote_ref, terms_hash)
        self.consent_requests: list[dict] = []
        self.mandate_requests: list[dict] = []

    @property
    def execute_calls(self) -> int:
        return sum(1 for m, p in self.calls if (m, p) == ("POST", "/payments/execute"))

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def client(self) -> PaymentsClient:
        return PaymentsClient("http://payments.test", transport=self.transport())

    def _receipt(self, n: int, amount: int, status: str, **kw) -> Receipt:
        return Receipt(payment_id=f"pay_FAKE{n:04d}", amount_paise=amount, status=status, mode=self.mode, created_at=now_iso(), **kw)

    def _execute(self, body: dict) -> httpx.Response:
        try:
            token = verify_gate_token(body["gate_token"])
        except GateTokenInvalid as e:
            return _error(403, "GATE_TOKEN_INVALID", e.reason)
        if (token["approval_id"], token["terms_hash"], token["quote_ref"], token["amount_paise"]) != (
                body["approval_id"], body["terms_hash"], body["quote_ref"], body["amount_paise"]):
            return _error(403, "GATE_TOKEN_INVALID", "body differs from token")
        key = body["idempotency_key"]
        if key in self.by_key:
            r = self.receipts[self.by_key[key]]
            return _reply(202 if r.status == "pending" else 200, r.model_dump(mode="json"))
        n = len(self.receipts) + 1
        if self.mode == "fallback_checkout":
            r = self._receipt(n, body["amount_paise"], "pending", pine_order_id=f"ord_FAKE{n:04d}", checkout_url=f"https://checkout.fake/{n}")
            self.pending_terms[r.payment_id] = (body["quote_ref"], body["terms_hash"])
            status = 202
        elif self.fail_executes > 0:
            self.fail_executes -= 1
            r, status = self._receipt(n, body["amount_paise"], "failed", failure_code="INSUFFICIENT_FUNDS"), 200
        else:
            r, status = self._receipt(n, body["amount_paise"], "succeeded", p3p_receipt="mock-receipt"), 200
            self.sim.issue(body["quote_ref"], body["terms_hash"], r.payment_id)
        self.receipts[r.payment_id] = r
        self.by_key[key] = r.payment_id
        return _reply(status, r.model_dump(mode="json"))

    def _get_payment(self, pid: str) -> httpx.Response:
        r = self.receipts.get(pid)
        if r is None:
            return _error(404, "PAYMENT_NOT_FOUND")
        if r.status == "pending":
            self.poll_counts[pid] = self.poll_counts.get(pid, 0) + 1
            if self.poll_counts[pid] > self.checkout_polls_pending:
                if self.checkout_outcome == "succeeded":
                    r = r.model_copy(update={"status": "succeeded"})
                    self.sim.issue(*self.pending_terms[pid], pid)
                elif self.checkout_outcome == "failed":
                    r = r.model_copy(update={"status": "failed", "failure_code": "CARD_DECLINED"})
                self.receipts[pid] = r
        return _reply(200, r.model_dump(mode="json"))

    def handle(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        self.calls.append((method, path))
        body = json.loads(request.content) if request.content else {}
        if (method, path) == ("POST", "/consents"):
            self.consent_requests.append(body)
            return _reply(201, {"consent_id": "consent_FAKE1", "consent_url": "https://consent.fake/c1", "status": "pending", "terms_binding": "local"})
        if method == "GET" and path.startswith("/consents/"):
            self.consent_polls += 1
            granted = self.consent_polls >= self.consent_grant_after_polls
            return _reply(200, {"consent_id": path.split("/")[2], "status": "granted" if granted else "pending", "terms_binding": "local"})
        if (method, path) == ("POST", "/mandates"):
            self.mandate_requests.append(body)
            if body["amount_paise"] > RAIL_CAP_PAISE:
                return _error(422, "AMOUNT_EXCEEDS_RAIL_CAP")
            if self.mode == "fallback_checkout":
                return _reply(200, {"mandate_id": "checkout", "rail": "CHECKOUT", "status": "active"})
            return _reply(200, {"mandate_id": "mandate_FAKE1", "rail": "UPI_OTM", "status": "pending"})
        if method == "GET" and path.startswith("/mandates/"):
            self.mandate_polls += 1
            active = self.mandate_polls >= self.mandate_active_after_polls
            return _reply(200, {"mandate_id": path.split("/")[2], "rail": "UPI_OTM", "status": "active" if active else "pending"})
        if (method, path) == ("POST", "/payments/execute"):
            return self._execute(body)
        if method == "GET" and path.startswith("/payments/"):
            return self._get_payment(path.split("/")[2])
        return _error(404, "NOT_FOUND", f"{method} {path}")

def make_fakes(mode: str = "mock", scenario: str = "match", **payments_kw) -> tuple[FakePayments, FakeInsurerSim]:
    sim = FakeInsurerSim(scenario)
    return FakePayments(sim, mode, **payments_kw), sim
```

- [ ] **Step 4: Run the tests**

Run: `cd services/core && uv run pytest tests/gate/test_clients.py -q`
Expected: `10 passed`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/pyproject.toml services/core/uv.lock services/core/app/gate/clients.py services/core/app/gate/fakes.py services/core/tests/gate/conftest.py services/core/tests/gate/test_clients.py
git commit -m "gate: typed httpx clients for payments and insurer-sim with in-process fakes (S06.5a)"
```

---

### Task S06.5b: Transition table, consent and mandate steps, cancel

**Files:**
- Create: `services/core/app/gate/machine.py`
- Create: `services/core/tests/gate/helpers.py`, `test_transitions.py`, `test_machine_setup.py`

**Interfaces:**
- Consumes: clients and fakes (S06.5a), `ApprovalSnapshot`, `GateState`, `GateRecord`, errors.
- Produces:
  - `machine.TRANSITIONS: dict[GateState, frozenset[GateState]]`, the single table (see "Resolved ambiguities" 6).
  - `GateService(payments, sim, *, now, sleep, audit, on_paid, return_url, poll_interval_s, issuance_retries)` with `start(approval, request)`, `on_consent`, `on_mandate_active`, `await_consent`, `await_mandate`, `cancel`, `get`, `consent_url`. State changes only through `_move`, which appends to `GateRecord.history` and emits an audit event `gate.<state>` (`gate.paused` for `paused_terms_changed`).
  - Test helper `helpers.Rig(scenario, mode, on_paid=None, **fake_kwargs)` with `.ready()`; `helpers.hero_approval()`.
  - The file's imports are declared once up front; the execute and re-approval methods arrive in S06.5c and S06.5d.

- [ ] **Step 1: Write the failing tests**

`services/core/tests/gate/helpers.py`:

```python
from app.contracts import builders
from app.contracts.common import SourceType
from app.gate.clients import QuoteRequest
from app.gate.fakes import make_fakes
from app.gate.fixture_registry import FixtureRegistry
from app.gate.machine import GateService
from app.gate.snapshot import create_approval

NOW = "2026-09-25T10:00:00.000000Z"
LATER = "2026-09-25T10:05:00.000000Z"
ACK = ["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"]

def hero_approval(now: str = NOW):
    ev = builders.evidence("ev_VOICE_1", SourceType.household_communication).model_copy(update={"confidence": 0.9})
    return create_approval(builders.recommendation_a(), "cand_FIXTURE_MIG", "MEMBER_03", ACK, now, "MEMBER_01", ev,
                           builders.policy_record_a(), FixtureRegistry(), verification=builders.verification_task())

class Rig:
    """A GateService wired to the in-process fakes. `sleeps` records every requested sleep instead of waiting."""
    def __init__(self, scenario: str = "match", mode: str = "mock", *, on_paid=None, **payments_kw):
        self.pay, self.sim = make_fakes(mode, scenario, **payments_kw)
        self.sleeps: list[float] = []
        self.svc = GateService(self.pay.client(), self.sim.client(), now=lambda: LATER, sleep=self.sleeps.append, on_paid=on_paid)
        self.approval = hero_approval()

    def ready(self):
        self.svc.start(self.approval, QuoteRequest.for_approval(self.approval, "persona_a"))
        self.svc.await_consent(self.approval.approval_id)
        return self.svc.await_mandate(self.approval.approval_id)
```

`services/core/tests/gate/test_transitions.py`:

```python
import pytest
from app.contracts.gate import GateRecord, GateState
from app.gate.errors import IllegalTransition, UnknownApproval
from app.gate.machine import TRANSITIONS
from tests.gate.helpers import Rig

ALL = list(GateState)
LEGAL = [(a, b) for a in ALL for b in TRANSITIONS[a]]
ILLEGAL = [(a, b) for a in ALL for b in ALL if b not in TRANSITIONS[a]]

def test_table_covers_every_state():
    assert set(TRANSITIONS) == set(ALL)

def test_terminal_states_have_no_exits():
    assert all(not TRANSITIONS[s] for s in (GateState.memory_updated, GateState.reapproval_required, GateState.cancelled, GateState.expired))

def test_paying_cannot_be_cancelled():
    assert GateState.cancelled not in TRANSITIONS[GateState.paying]

@pytest.mark.parametrize("a,b", ILLEGAL, ids=[f"{a.value}->{b.value}" for a, b in ILLEGAL])
def test_every_illegal_pair_raises(a, b):  # S06 acceptance 5
    rig = Rig()
    rec = GateRecord(approval=rig.approval, state=a, history=[])
    with pytest.raises(IllegalTransition):
        rig.svc._move(rec, b, "test")
    assert rec.state == a and rec.history == []

@pytest.mark.parametrize("a,b", LEGAL, ids=[f"{a.value}->{b.value}" for a, b in LEGAL])
def test_every_legal_pair_moves_and_is_recorded(a, b):
    rig = Rig()
    rec = GateRecord(approval=rig.approval, state=a, history=[])
    rig.svc._move(rec, b, "test")
    assert rec.state == b and rec.history[-1]["from"] == a.value and rec.history[-1]["to"] == b.value
    assert rig.svc.audit_log[-1]["type"] == ("gate.paused" if b == GateState.paused_terms_changed else f"gate.{b.value}")

def test_unknown_approval_id():
    with pytest.raises(UnknownApproval):
        Rig().svc.get("apr_nope")
```

`services/core/tests/gate/test_machine_setup.py`:

```python
import pytest
from app.contracts.gate import GateState
from app.gate.clients import ApiError, QuoteRequest
from app.gate.errors import ConsentNotGranted, MandateNotActive
from tests.gate.helpers import Rig

def test_start_requests_a_consent_bound_to_the_approval():
    rig = Rig()
    rec = rig.svc.start(rig.approval, QuoteRequest.for_approval(rig.approval, "persona_a"))
    assert rec.state == GateState.consent_pending and rec.consent_id == "consent_FAKE1"
    req = rig.pay.consent_requests[0]
    assert (req["approval_id"], req["max_txn_paise"], req["terms_hash"], req["expires_at"]) == (
        rig.approval.approval_id, 5_200_000, rig.approval.terms_hash, rig.approval.expires_at)
    assert rig.svc.consent_url(rig.approval.approval_id) == "https://consent.fake/c1"

def test_consent_then_mandate_reach_ready():
    rig = Rig(consent_grant_after_polls=3, mandate_active_after_polls=2)
    rec = rig.ready()
    assert rec.state == GateState.ready and rec.mandate_id == "mandate_FAKE1"
    assert rig.sleeps == [2.0, 2.0, 2.0]  # 2 waits for consent, 1 for the mandate
    assert [h["to"] for h in rec.history] == ["consent_pending", "mandate_pending", "ready"]
    assert rig.pay.mandate_requests[0]["amount_paise"] == 5_200_000

def test_on_consent_before_grant_raises_and_changes_nothing():
    rig = Rig(consent_grant_after_polls=99)
    rig.svc.start(rig.approval, QuoteRequest.for_approval(rig.approval, "persona_a"))
    with pytest.raises(ConsentNotGranted):
        rig.svc.on_consent(rig.approval.approval_id)
    assert rig.svc.get(rig.approval.approval_id).state == GateState.consent_pending

def test_on_mandate_active_before_activation_raises():
    rig = Rig(mandate_active_after_polls=99)
    rig.svc.start(rig.approval, QuoteRequest.for_approval(rig.approval, "persona_a"))
    rig.svc.await_consent(rig.approval.approval_id)
    with pytest.raises(MandateNotActive):
        rig.svc.on_mandate_active(rig.approval.approval_id)

def test_fallback_checkout_mandate_is_immediately_active():
    rig = Rig(mode="fallback_checkout")
    rec = rig.ready()
    assert rec.mandate_id == "checkout" and rig.pay.mandate_polls == 0

def test_mandate_over_the_rail_cap_surfaces_the_payments_error():
    rig = Rig()
    big = rig.approval.model_copy(update={"max_payable_paise": 10_000_001})
    rig.svc.start(big, QuoteRequest.for_approval(big, "persona_a"))
    with pytest.raises(ApiError) as e:
        rig.svc.await_consent(big.approval_id)
    assert e.value.code == "AMOUNT_EXCEEDS_RAIL_CAP"
    assert rig.svc.get(big.approval_id).state == GateState.consent_pending

def test_cancel_from_ready():
    rig = Rig()
    rig.ready()
    assert rig.svc.cancel(rig.approval.approval_id, "user changed their mind").state == GateState.cancelled
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd services/core && uv run pytest tests/gate/test_transitions.py tests/gate/test_machine_setup.py -q`
Expected: collection error `ModuleNotFoundError: No module named 'app.gate.machine'`.

- [ ] **Step 3: Implement**

`services/core/app/gate/machine.py`:

```python
"""Gate state machine (S06 section 5). All network I/O goes through the typed clients; all time through `now` and `sleep`."""
import copy
import threading
import time
from dataclasses import dataclass
from typing import Callable
import httpx
from app import clock
from app.contracts.common import Evidence, SourceType
from app.contracts.gate import ApprovalSnapshot, Direction, FinalTerms, GateRecord, GateState, Receipt, Severity, TermChange, TermDiff
from app.contracts.hashing import terms_hash
from app.gate.clients import ApiError, ExecuteRequest, InsurerSimClient, Issuance, PaymentsClient, QuoteRequest
from app.gate.diff import diff_terms, format_rupees
from app.gate.errors import (
    ConsentNotGranted, ExecuteInProgress, IllegalTransition, MandateNotActive, PolicyholderNotConfirmed, UnacknowledgedUnknowns, UnknownApproval)
from app.gate.snapshot import MIN_CONFIRMATION_CONFIDENCE, approval_expiry
from app.gate.token import issue_gate_token
from app.ids import new_id

S = GateState
TRANSITIONS: dict[GateState, frozenset[GateState]] = {
    S.approved: frozenset({S.consent_pending, S.ready, S.cancelled, S.expired}),  # approved -> ready only when a re-approval reuses the mandate
    S.consent_pending: frozenset({S.mandate_pending, S.cancelled, S.expired}),
    S.mandate_pending: frozenset({S.ready, S.cancelled, S.expired}),
    S.ready: frozenset({S.rechecking, S.cancelled, S.expired}),
    S.rechecking: frozenset({S.matched, S.paused_terms_changed, S.ready, S.cancelled}),  # -> ready when insurer-sim cannot be reached
    S.matched: frozenset({S.paying, S.cancelled}),
    S.paying: frozenset({S.paid, S.payment_failed}),  # never cancellable: money may be in flight
    S.paid: frozenset({S.memory_updated}),
    S.payment_failed: frozenset({S.rechecking, S.cancelled, S.expired}),
    S.paused_terms_changed: frozenset({S.reapproval_required, S.cancelled, S.expired}),
    S.memory_updated: frozenset(), S.reapproval_required: frozenset(), S.cancelled: frozenset(), S.expired: frozenset(),
}
IN_FLIGHT = frozenset({S.rechecking, S.matched, S.paying})
POLL_TIMEOUT_S = {"fallback_checkout": 180.0}
DEFAULT_POLL_TIMEOUT_S = 30.0

@dataclass
class _Ctx:
    request: QuoteRequest
    proposal_id: str | None = None
    consent_url: str | None = None
    mandate_status: str | None = None
    mandate_amount_paise: int | None = None
    attempt: int = 1
    in_progress: bool = False
    checkout_url: str | None = None
    issuance: Issuance | None = None

class GateService:
    def __init__(self, payments: PaymentsClient, sim: InsurerSimClient, *, now: Callable[[], str] = clock.now_iso,
                 sleep: Callable[[float], None] = time.sleep, audit: Callable[[dict], None] | None = None,
                 on_paid: Callable[[GateRecord, Issuance | None], None] | None = None,
                 return_url: str = "http://localhost:3000/approval/return", poll_interval_s: float = 2.0, issuance_retries: int = 5):
        self.payments, self.sim, self.now, self.sleep = payments, sim, now, sleep
        self.audit_log: list[dict] = []
        self._audit = audit
        self.on_paid, self.return_url = on_paid, return_url
        self.poll_interval_s, self.issuance_retries = poll_interval_s, issuance_retries
        self._records: dict[str, GateRecord] = {}
        self._ctx: dict[str, _Ctx] = {}
        self._lock = threading.RLock()

    # ---- bookkeeping -------------------------------------------------------------------------------------------------
    def _emit(self, type_: str, rec: GateRecord, summary: str, data: dict | None = None) -> None:
        event = {"type": type_, "household_id": rec.approval.household_id, "at": self.now(), "summary": summary,
                 "data": {"approval_id": rec.approval.approval_id, **(data or {})}}
        self.audit_log.append(event)
        if self._audit:
            self._audit(event)

    def _get(self, approval_id: str) -> tuple[GateRecord, _Ctx]:
        try:
            return self._records[approval_id], self._ctx[approval_id]
        except KeyError:
            raise UnknownApproval(approval_id) from None

    def get(self, approval_id: str) -> GateRecord:
        with self._lock:
            return copy.deepcopy(self._get(approval_id)[0])

    def consent_url(self, approval_id: str) -> str | None:
        return self._get(approval_id)[1].consent_url

    def checkout_url(self, approval_id: str) -> str | None:
        return self._get(approval_id)[1].checkout_url

    def issuance(self, approval_id: str) -> Issuance | None:
        return self._get(approval_id)[1].issuance

    def _move(self, rec: GateRecord, to: GateState, reason: str, data: dict | None = None) -> None:
        """The only place state changes. Illegal pairs raise; every move lands in history and the audit log."""
        with self._lock:
            if to not in TRANSITIONS[rec.state]:
                raise IllegalTransition(f"{rec.state.value} -> {to.value}")
            rec.history.append({"from": rec.state.value, "to": to.value, "at": self.now(), "reason": reason})
            rec.state = to
            kind = "paused" if to == S.paused_terms_changed else to.value
            self._emit(f"gate.{kind}", rec, f"{rec.approval.approval_id}: {rec.history[-1]['from']} -> {to.value} ({reason})", data)

    def _register(self, approval: ApprovalSnapshot, ctx: _Ctx) -> GateRecord:
        with self._lock:
            if approval.approval_id in self._records:
                raise IllegalTransition(f"approval {approval.approval_id} already started")
            rec = GateRecord(approval=approval, state=S.approved, history=[])
            self._records[approval.approval_id], self._ctx[approval.approval_id] = rec, ctx
            self._emit("gate.approved", rec, f"approval {approval.approval_id} created", {"terms_hash": approval.terms_hash})
            return rec

    def _expire_if_due(self, rec: GateRecord) -> bool:
        with self._lock:
            if rec.state not in IN_FLIGHT and TRANSITIONS[rec.state] & {S.expired} and self.now() > rec.approval.expires_at:
                self._move(rec, S.expired, "past expires_at")
                return True
            return False

    def _until(self, fn: Callable[[], GateRecord], timeout_s: float, retry_on: type[Exception]) -> GateRecord:
        tries = max(1, int(timeout_s // self.poll_interval_s))
        for i in range(tries):
            try:
                return fn()
            except retry_on:
                if i == tries - 1:
                    raise
                self.sleep(self.poll_interval_s)
        raise AssertionError("unreachable")

    # ---- consent and mandate -----------------------------------------------------------------------------------------
    def start(self, approval: ApprovalSnapshot, request: QuoteRequest) -> GateRecord:
        """approved -> consent_pending."""
        ctx = _Ctx(request=request)
        rec = self._register(approval, ctx)
        consent = self.payments.create_consent(approval.approval_id, approval.max_payable_paise, approval.terms_hash,
                                               approval.expires_at, self.return_url)
        rec.consent_id, ctx.consent_url = consent.consent_id, consent.consent_url
        self._move(rec, S.consent_pending, "consent requested")
        return self.get(approval.approval_id)

    def on_consent(self, approval_id: str) -> GateRecord:
        """consent_pending -> mandate_pending, once payments reports the consent granted."""
        rec, ctx = self._get(approval_id)
        if self._expire_if_due(rec):
            return self.get(approval_id)
        if rec.state != S.consent_pending:
            raise IllegalTransition(f"on_consent from {rec.state.value}")
        status = self.payments.get_consent(rec.consent_id).status
        if status == "pending":
            raise ConsentNotGranted("consent is still pending")
        if status in ("denied", "expired"):
            self._move(rec, S.cancelled if status == "denied" else S.expired, f"consent {status}")
            return self.get(approval_id)
        mandate = self.payments.create_mandate(approval_id, rec.consent_id, rec.approval.max_payable_paise)
        rec.mandate_id, ctx.mandate_status, ctx.mandate_amount_paise = mandate.mandate_id, mandate.status, rec.approval.max_payable_paise
        self._move(rec, S.mandate_pending, "consent granted, mandate created")
        return self.get(approval_id)

    def on_mandate_active(self, approval_id: str) -> GateRecord:
        """mandate_pending -> ready."""
        rec, ctx = self._get(approval_id)
        if self._expire_if_due(rec):
            return self.get(approval_id)
        if rec.state != S.mandate_pending:
            raise IllegalTransition(f"on_mandate_active from {rec.state.value}")
        if ctx.mandate_status != "active":
            ctx.mandate_status = self.payments.get_mandate(rec.mandate_id).status
        if ctx.mandate_status == "pending":
            raise MandateNotActive("mandate is still pending")
        if ctx.mandate_status in ("failed", "expired"):
            self._move(rec, S.cancelled, f"mandate {ctx.mandate_status}")
            return self.get(approval_id)
        self._move(rec, S.ready, "mandate active")
        return self.get(approval_id)

    def await_consent(self, approval_id: str, timeout_s: float = 180.0) -> GateRecord:
        return self._until(lambda: self.on_consent(approval_id), timeout_s, ConsentNotGranted)

    def await_mandate(self, approval_id: str, timeout_s: float = 30.0) -> GateRecord:
        return self._until(lambda: self.on_mandate_active(approval_id), timeout_s, MandateNotActive)

    # ---- cancel ------------------------------------------------------------------------------------------------------
    def cancel(self, approval_id: str, reason: str) -> GateRecord:
        with self._lock:
            rec, _ = self._get(approval_id)
            self._move(rec, S.cancelled, reason)
            return self.get(approval_id)
```

- [ ] **Step 4: Run the tests**

Run: `cd services/core && uv run pytest tests/gate/test_transitions.py tests/gate/test_machine_setup.py -q`
Expected: `207 passed` (one case per illegal pair, one per legal pair, table checks, and the consent and mandate flow).

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/machine.py services/core/tests/gate/helpers.py services/core/tests/gate/test_transitions.py services/core/tests/gate/test_machine_setup.py
git commit -m "gate: transition table, consent and mandate steps, cancel (S06.5b)"
```

---

### Task S06.5c: Execute with fresh recheck, amount guard, concurrency, retry and fallback checkout

**Files:**
- Modify: `services/core/app/gate/machine.py` (append methods)
- Create: `services/core/tests/gate/test_execute.py`, `services/core/tests/gate/test_fallback_checkout.py`

**Interfaces:**
- Consumes: `GateService` (S06.5b), `diff_terms`, `issue_gate_token`, `terms_hash`, `PaymentsClient.execute/get_payment`, `InsurerSimClient.get_final_terms/get_issuance`.
- Produces on `GateService`:
  - `execute(approval_id) -> GateRecord`: guards 409 (`ExecuteInProgress`) with a lock plus `in_progress` flag; `ready | payment_failed -> rechecking`; fetches final terms every time (proposal created once, `get_final_terms` per execute; renewals post a new quote); `_check` = `diff_terms` plus the amount guard (final premium above `max_payable_paise`) plus a final-hash consistency check; `matched` issues the gate token from the final terms hash, quote_ref and premium; `paying`; then `paid` or `payment_failed`. Insurer-sim unreachable returns to `ready` and re-raises.
  - `fallback_checkout`: a 202 pending Receipt emits `payment.initiated` (with `checkout_url`), then polls `GET /payments/:id` every `poll_interval_s` (2 s) for 180 s (30 s in other modes); on `succeeded` reads `GET /v1/quotes/:ref/issuance` (`issuance(approval_id)`). Poll timeout leaves `paying`; `poll_payment(approval_id)` resumes.
  - `on_paid(record, issuance)` hook then `memory_updated`; without a hook the record ends at `paid`.

- [ ] **Step 1: Write the failing tests**

`services/core/tests/gate/test_execute.py`:

```python
import threading
import httpx
import pytest
from app.contracts.gate import GateState, TermDiff
from app.gate.clients import QuoteRequest
from app.gate.errors import ExecuteInProgress, IllegalTransition
from tests.gate.helpers import Rig

def phases(rec):
    return [h["to"] for h in rec.history]

def test_execute_before_ready_is_illegal_and_calls_nothing():  # S06 acceptance 5: approved -> paying
    rig = Rig()
    rig.svc.start(rig.approval, QuoteRequest.for_approval(rig.approval, "persona_a"))
    with pytest.raises(IllegalTransition):
        rig.svc.execute(rig.approval.approval_id)
    assert rig.pay.execute_calls == 0 and rig.sim.final_terms_calls == 0

def test_match_pays_exactly_once_and_reaches_memory_updated():  # S06 acceptance 3 (happy path)
    seen = []
    rig = Rig("match", on_paid=lambda rec, issuance: seen.append((rec.state, issuance)))
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.memory_updated
    assert phases(rec)[-5:] == ["rechecking", "matched", "paying", "paid", "memory_updated"]
    assert rig.pay.execute_calls == 1 and rec.receipt.status == "succeeded" and rec.receipt.amount_paise == 5_200_000
    assert rec.last_diff.matched and rec.last_diff.changes == []
    assert seen[0][0] == GateState.paid and seen[0][1].simulated_policy_ref == "SIM-POL-0001"

def test_match_without_a_memory_hook_ends_paid():
    rig = Rig("match")
    rig.ready()
    assert rig.svc.execute(rig.approval.approval_id).state == GateState.paid

def test_room_rent_modified_pauses_without_calling_payments_execute():  # S06 acceptance 3 (pause path)
    rig = Rig("room_rent_modified")
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paused_terms_changed and rig.pay.execute_calls == 0
    assert [c.path for c in rec.last_diff.changes] == ["room_rent", "premium_paise"]
    assert rec.last_final_terms.terms.premium_paise == 4_836_000 and rec.receipt is None

def test_pause_emits_gate_paused_with_paths_and_severity_only():
    rig = Rig("room_rent_modified")
    rig.ready()
    rig.svc.execute(rig.approval.approval_id)
    (event,) = [e for e in rig.svc.audit_log if e["type"] == "gate.paused"]
    assert event["data"]["changes"] == [{"path": "room_rent", "severity": "material"}, {"path": "premium_paise", "severity": "informational"}]

def test_port_underwriting_loading_pauses_with_no_execute():
    rig = Rig("port_underwriting_loading")
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paused_terms_changed and rig.pay.execute_calls == 0

def test_version_revised_still_pays_with_the_final_hash():
    rig = Rig("version_revised")
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paid and rec.last_diff.matched and len(rec.last_diff.changes) == 1
    assert rec.last_final_terms.terms_hash != rig.approval.terms_hash

def test_amount_guard_holds_when_diff_terms_wrongly_says_matched(monkeypatch):  # S06 acceptance 4
    monkeypatch.setattr("app.gate.machine.diff_terms", lambda approved, final: TermDiff(matched=True, changes=[]))
    rig = Rig("port_underwriting_loading")
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paused_terms_changed and rig.pay.execute_calls == 0
    assert rec.last_diff.changes[0].path == "premium_paise" and "above the approved maximum" in rec.last_diff.changes[0].message

def test_inconsistent_final_hash_pauses():
    rig = Rig("match")
    rig.ready()
    rig.sim.tamper = lambda final: final.model_copy(update={"terms_hash": "sha256:" + "0" * 64})
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paused_terms_changed and rig.pay.execute_calls == 0
    assert rec.last_diff.changes[-1].path == "terms_hash"

def test_retry_after_payment_failed_fetches_final_terms_again():  # S06 acceptance 8
    rig = Rig("match", fail_executes=1)
    rig.ready()
    first = rig.svc.execute(rig.approval.approval_id)
    assert first.state == GateState.payment_failed and rig.sim.final_terms_calls == 1
    assert [e for e in rig.svc.audit_log if e["type"] == "gate.payment_failed"][0]["data"]["failure_code"] == "INSUFFICIENT_FUNDS"
    second = rig.svc.execute(rig.approval.approval_id)
    assert second.state == GateState.paid and rig.sim.final_terms_calls == 2
    assert rig.pay.execute_calls == 2 and len(rig.pay.by_key) == 2  # a fresh idempotency key for the new attempt

def test_retry_after_failure_pauses_if_the_terms_moved_meanwhile():
    rig = Rig("match", fail_executes=1)
    rig.ready()
    assert rig.svc.execute(rig.approval.approval_id).state == GateState.payment_failed
    rig.sim.scenario = "room_rent_modified"
    assert rig.svc.execute(rig.approval.approval_id).state == GateState.paused_terms_changed
    assert rig.pay.execute_calls == 1

def test_recheck_unavailable_returns_to_ready_and_never_pays():
    rig = Rig("match")
    rig.ready()
    def down(_):
        raise httpx.ConnectError("insurer-sim down")
    rig.sim.gate = down
    with pytest.raises(httpx.ConnectError):
        rig.svc.execute(rig.approval.approval_id)
    assert rig.svc.get(rig.approval.approval_id).state == GateState.ready and rig.pay.execute_calls == 0
    rig.sim.gate = None
    assert rig.svc.execute(rig.approval.approval_id).state == GateState.paid

def test_two_simultaneous_executes_one_gets_409():  # S06 section 5 concurrency
    rig = Rig("match")
    rig.ready()
    release, results = threading.Event(), []
    rig.sim.gate = lambda _: release.wait(5)
    def call():
        try:
            results.append(("ok", rig.svc.execute(rig.approval.approval_id)))
        except ExecuteInProgress as e:
            results.append(("409", e))
    threads = [threading.Thread(target=call) for _ in range(2)]
    for t in threads:
        t.start()
    for _ in range(500):
        if any(kind == "409" for kind, _ in results):
            break
        threading.Event().wait(0.01)
    release.set()
    for t in threads:
        t.join(5)
    assert sorted(kind for kind, _ in results) == ["409", "ok"]
    assert ExecuteInProgress.http_status == 409 and rig.pay.execute_calls == 1

def test_execute_after_approval_expiry_moves_to_expired_without_calls():
    rig = Rig("match")
    rig.ready()
    rig.svc.now = lambda: "2026-09-29T00:00:00.000000Z"
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.expired and rig.pay.execute_calls == 0 and rig.sim.final_terms_calls == 0

def test_execute_on_a_paid_record_is_illegal():
    rig = Rig("match")
    rig.ready()
    rig.svc.execute(rig.approval.approval_id)
    with pytest.raises(IllegalTransition):
        rig.svc.execute(rig.approval.approval_id)
    assert rig.pay.execute_calls == 1
```

`services/core/tests/gate/test_fallback_checkout.py`:

```python
import pytest
from app.contracts.gate import GateState
from app.gate.errors import ExecuteInProgress
from tests.gate.helpers import Rig

def test_fallback_flow_202_pending_then_poll_then_issuance():
    rig = Rig("match", mode="fallback_checkout", checkout_polls_pending=2)
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paid and rec.receipt.mode == "fallback_checkout" and rec.receipt.pine_order_id == "ord_FAKE0001"
    assert rig.pay.execute_calls == 1
    assert rig.sleeps == [2.0, 2.0]  # polled every 2 s while the customer paid
    (pending,) = [e for e in rig.svc.audit_log if e["type"] == "payment.initiated"]
    assert pending["data"]["checkout_url"] == "https://checkout.fake/1"
    assert rig.svc.checkout_url(rig.approval.approval_id) == "https://checkout.fake/1"
    assert rig.svc.issuance(rig.approval.approval_id).simulated_policy_ref == "SIM-POL-0001"  # read from GET /v1/quotes/:ref/issuance
    assert ("GET", "/payments/pay_FAKE0001") in rig.pay.calls

def test_fallback_checkout_failure_records_the_pine_failure_code():
    rig = Rig("match", mode="fallback_checkout", checkout_polls_pending=1, checkout_outcome="failed")
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.payment_failed and rec.receipt.failure_code == "CARD_DECLINED"
    (failed,) = [e for e in rig.svc.audit_log if e["type"] == "gate.payment_failed"]
    assert failed["data"]["failure_code"] == "CARD_DECLINED"

def test_fallback_poll_timeout_leaves_paying_and_blocks_a_second_order_until_resumed():
    rig = Rig("match", mode="fallback_checkout", checkout_outcome="pending")
    rig.ready()
    rec = rig.svc.execute(rig.approval.approval_id)
    assert rec.state == GateState.paying and len(rig.sleeps) == 90  # 180 s at 2 s
    with pytest.raises(ExecuteInProgress):
        rig.svc.execute(rig.approval.approval_id)
    assert rig.pay.execute_calls == 1
    rig.pay.checkout_outcome = "succeeded"
    assert rig.svc.poll_payment(rig.approval.approval_id).state == GateState.paid
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd services/core && uv run pytest tests/gate/test_execute.py tests/gate/test_fallback_checkout.py -q`
Expected: every test fails with `AttributeError: 'GateService' object has no attribute 'execute'`.

- [ ] **Step 3: Implement**

Append these methods to the end of the `GateService` class in `services/core/app/gate/machine.py` (after `cancel`):

```python
    # ---- execute -----------------------------------------------------------------------------------------------------
    def execute(self, approval_id: str) -> GateRecord:
        with self._lock:
            rec, ctx = self._get(approval_id)
            if ctx.in_progress or rec.state in IN_FLIGHT:
                raise ExecuteInProgress(f"execute already running or payment in flight for {approval_id} ({rec.state.value})")
            if self._expire_if_due(rec):
                return self.get(approval_id)
            self._move(rec, S.rechecking, "execute")  # IllegalTransition unless ready or payment_failed
            ctx.in_progress = True
        try:
            self._run(rec, ctx)
        finally:
            with self._lock:
                ctx.in_progress = False
        return self.get(approval_id)

    def _fetch_final(self, ctx: _Ctx) -> FinalTerms:
        """Never cached: every execute, retries included, asks insurer-sim again."""
        if ctx.request.action.value == "renew":
            return self.sim.renewal_quote(ctx.request)
        if ctx.proposal_id is None:
            ctx.proposal_id = self.sim.create_proposal(ctx.request)
        return self.sim.get_final_terms(ctx.proposal_id)

    def _check(self, approval: ApprovalSnapshot, final: FinalTerms) -> TermDiff:
        """diff_terms plus the two guards that do not depend on it: the amount cap and the final hash."""
        diff = diff_terms(approval.terms, final.terms)
        extra: list[TermChange] = []
        if final.terms.premium_paise > approval.max_payable_paise and not any(c.path == "premium_paise" for c in diff.changes):
            extra.append(TermChange(path="premium_paise", approved=approval.max_payable_paise, final=final.terms.premium_paise,
                                    severity=Severity.material, direction=Direction.worse,
                                    message=f"Premium {format_rupees(final.terms.premium_paise)} is above the approved maximum {format_rupees(approval.max_payable_paise)}"))
        if terms_hash(final.terms) != final.terms_hash:
            extra.append(TermChange(path="terms_hash", approved=None, final=final.terms_hash, severity=Severity.material,
                                    direction=Direction.neutral, message="Insurer terms hash does not match the terms it returned"))
        matched = diff.matched and not extra and final.terms.premium_paise <= approval.max_payable_paise
        return TermDiff(matched=matched, changes=diff.changes + extra)

    def _run(self, rec: GateRecord, ctx: _Ctx) -> None:
        approval = rec.approval
        try:
            final = self._fetch_final(ctx)
        except (ApiError, httpx.HTTPError) as e:
            self._move(rec, S.ready, "recheck unavailable", {"error": getattr(e, "code", type(e).__name__)})
            raise
        diff = self._check(approval, final)
        rec.last_final_terms, rec.last_diff = final, diff
        if not diff.matched:
            self._move(rec, S.paused_terms_changed, "final terms differ from the approval",
                       {"changes": [{"path": c.path, "severity": c.severity.value} for c in diff.changes]})
            return
        self._move(rec, S.matched, "final terms match the approval")
        token = issue_gate_token(approval.approval_id, final.terms_hash, final.quote_ref, final.terms.premium_paise)
        self._move(rec, S.paying, "payment started")
        req = ExecuteRequest(approval_id=approval.approval_id, gate_token=token, quote_ref=final.quote_ref, pay_url=final.pay_url,
                             amount_paise=final.terms.premium_paise, terms_hash=final.terms_hash,
                             idempotency_key=f"{approval.approval_id}:{ctx.attempt}")
        try:
            receipt = self.payments.execute(req)
        except ApiError as e:
            self._fail(rec, ctx, e.code, definitive=True)
            return
        except httpx.HTTPError:
            self._fail(rec, ctx, "PAYMENTS_UNREACHABLE", definitive=False)  # same idempotency key on retry
            return
        self._settle(rec, ctx, receipt)

    # ---- payment outcome ---------------------------------------------------------------------------------------------
    def _settle(self, rec: GateRecord, ctx: _Ctx, receipt: Receipt) -> None:
        rec.receipt = receipt
        if receipt.status == "succeeded":
            self._paid(rec, ctx)
        elif receipt.status == "failed":
            self._fail(rec, ctx, receipt.failure_code or "PAYMENT_FAILED", definitive=True)
        else:
            ctx.checkout_url = receipt.checkout_url
            self._emit("payment.initiated", rec, "payment pending", {"payment_id": receipt.payment_id, "checkout_url": receipt.checkout_url})
            self._poll(rec, ctx)

    def _poll(self, rec: GateRecord, ctx: _Ctx) -> None:
        """Poll GET /payments/:id every poll_interval_s: 180 s in fallback_checkout (a customer is paying by card), 30 s otherwise.
        On timeout the record stays `paying`: the customer may still complete checkout, so a retry must not start a second order."""
        timeout = POLL_TIMEOUT_S.get(rec.receipt.mode, DEFAULT_POLL_TIMEOUT_S)
        for i in range(max(1, int(timeout // self.poll_interval_s))):
            receipt = self.payments.get_payment(rec.receipt.payment_id)
            rec.receipt = receipt
            if receipt.status != "pending":
                self._settle(rec, ctx, receipt)
                return
            self.sleep(self.poll_interval_s)

    def poll_payment(self, approval_id: str) -> GateRecord:
        """Resume polling for a record left in `paying` after a poll timeout."""
        with self._lock:
            rec, ctx = self._get(approval_id)
            if rec.state != S.paying or rec.receipt is None:
                raise IllegalTransition(f"poll_payment from {rec.state.value}")
            if ctx.in_progress:
                raise ExecuteInProgress(approval_id)
            ctx.in_progress = True
        try:
            self._poll(rec, ctx)
        finally:
            with self._lock:
                ctx.in_progress = False
        return self.get(approval_id)

    def _fail(self, rec: GateRecord, ctx: _Ctx, code: str, *, definitive: bool) -> None:
        if definitive:
            ctx.attempt += 1  # the next execute gets a fresh idempotency key
        self._move(rec, S.payment_failed, "payment failed", {"failure_code": code})

    def _paid(self, rec: GateRecord, ctx: _Ctx) -> None:
        self._move(rec, S.paid, "payment succeeded", {"payment_id": rec.receipt.payment_id})
        quote_ref = rec.last_final_terms.quote_ref
        for i in range(self.issuance_retries):
            try:
                ctx.issuance = self.sim.get_issuance(quote_ref)
            except (ApiError, httpx.HTTPError):
                ctx.issuance = None
            if ctx.issuance is not None:
                break
            self.sleep(self.poll_interval_s)
        if self.on_paid is not None:
            self.on_paid(copy.deepcopy(rec), ctx.issuance)
            self._move(rec, S.memory_updated, "memory updated")
```

- [ ] **Step 4: Run the tests**

Run: `cd services/core && uv run pytest tests/gate/test_execute.py tests/gate/test_fallback_checkout.py -q`
Expected: `18 passed`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/machine.py services/core/tests/gate/test_execute.py services/core/tests/gate/test_fallback_checkout.py
git commit -m "gate: execute with fresh recheck, amount guard, single-flight, retry and fallback checkout polling (S06.5c)"
```

---

### Task S06.5d: Re-approval and mandate reuse

**Files:**
- Modify: `services/core/app/gate/machine.py` (append `reapprove`)
- Create: `services/core/tests/gate/test_reapprove.py`

**Interfaces:**
- Consumes: `GateService` (S06.5c), `approval_expiry`, `MIN_CONFIRMATION_CONFIDENCE`, `terms_hash`, `new_id`.
- Produces `GateService.reapprove(approval_id, approved_by, acknowledged_unknowns, policyholder_confirmation=None) -> GateRecord` (the new record):
  - Only from `paused_terms_changed`. The old record moves to `reapproval_required`. The new `ApprovalSnapshot` is built from `last_final_terms` with `supersedes_approval_id` set and `max_payable_paise` equal to the final premium; it reuses the same proposal (its final terms are what was re-approved).
  - Premium within the existing mandate amount: mandate reused, `approved -> ready`, no new consent. Higher premium: new consent (`consent_pending`) and a new mandate later.
  - Every previously acknowledged unknown must stay acknowledged. If the old approver was not the policyholder, fresh confirmation evidence (`user_input` or `household_communication`, confidence >= 0.8) is required.

- [ ] **Step 1: Write the failing test**

`services/core/tests/gate/test_reapprove.py`:

```python
import pytest
from app.contracts import builders
from app.contracts.common import SourceType
from app.contracts.hashing import terms_hash
from app.contracts.gate import GateState
from app.gate.errors import IllegalTransition, PolicyholderNotConfirmed, UnacknowledgedUnknowns
from tests.gate.helpers import ACK, Rig

def paused(scenario):
    rig = Rig(scenario)
    rig.ready()
    rig.svc.execute(rig.approval.approval_id)
    assert rig.svc.get(rig.approval.approval_id).state == GateState.paused_terms_changed
    return rig

def evidence():
    return builders.evidence("ev_VOICE_2", SourceType.household_communication).model_copy(update={"confidence": 0.9})

def test_reapprove_supersedes_and_carries_the_final_terms():  # S06 acceptance 3 (re-approve)
    rig = paused("room_rent_modified")
    old_id = rig.approval.approval_id
    new = rig.svc.reapprove(old_id, "MEMBER_03", ACK, evidence())
    old = rig.svc.get(old_id)
    assert old.state == GateState.reapproval_required
    a = new.approval
    assert a.supersedes_approval_id == old_id and a.approval_id != old_id
    assert a.terms == old.last_final_terms.terms and a.terms_hash == terms_hash(a.terms)
    assert a.max_payable_paise == 4_836_000 and a.policyholder_confirmation_evidence_id == "ev_VOICE_2"

def test_lower_premium_reuses_the_mandate_and_then_pays():
    rig = paused("room_rent_modified")
    consents_before = len(rig.pay.consent_requests)
    new = rig.svc.reapprove(rig.approval.approval_id, "MEMBER_03", ACK, evidence())
    assert new.state == GateState.ready and new.mandate_id == "mandate_FAKE1"
    assert len(rig.pay.consent_requests) == consents_before and len(rig.pay.mandate_requests) == 1
    done = rig.svc.execute(new.approval.approval_id)
    assert done.state == GateState.paid and rig.pay.execute_calls == 1 and done.receipt.amount_paise == 4_836_000

def test_higher_premium_needs_a_new_consent_and_mandate():
    rig = paused("port_underwriting_loading")
    new = rig.svc.reapprove(rig.approval.approval_id, "MEMBER_03", ACK, evidence())
    assert new.state == GateState.consent_pending and new.approval.max_payable_paise == 6_136_000
    assert len(rig.pay.consent_requests) == 2 and rig.pay.consent_requests[1]["max_txn_paise"] == 6_136_000
    rig.svc.await_consent(new.approval.approval_id)
    rig.svc.await_mandate(new.approval.approval_id)
    assert len(rig.pay.mandate_requests) == 2 and rig.pay.mandate_requests[1]["amount_paise"] == 6_136_000
    assert rig.svc.execute(new.approval.approval_id).state == GateState.paid

def test_reapprove_only_from_paused():
    rig = Rig("match")
    rig.ready()
    with pytest.raises(IllegalTransition):
        rig.svc.reapprove(rig.approval.approval_id, "MEMBER_03", ACK, evidence())

def test_reapprove_must_keep_every_acknowledged_unknown():
    rig = paused("room_rent_modified")
    with pytest.raises(UnacknowledgedUnknowns):
        rig.svc.reapprove(rig.approval.approval_id, "MEMBER_03", ACK[:1], evidence())
    assert rig.svc.get(rig.approval.approval_id).state == GateState.paused_terms_changed

def test_reapprove_by_a_non_policyholder_needs_fresh_confirmation():
    rig = paused("room_rent_modified")
    with pytest.raises(PolicyholderNotConfirmed):
        rig.svc.reapprove(rig.approval.approval_id, "MEMBER_03", ACK)
    weak = evidence().model_copy(update={"confidence": 0.5})
    with pytest.raises(PolicyholderNotConfirmed):
        rig.svc.reapprove(rig.approval.approval_id, "MEMBER_03", ACK, weak)
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd services/core && uv run pytest tests/gate/test_reapprove.py -q`
Expected: every test fails with `AttributeError: 'GateService' object has no attribute 'reapprove'`.

- [ ] **Step 3: Implement**

Append to the end of the `GateService` class in `services/core/app/gate/machine.py`:

```python
    # ---- re-approval -------------------------------------------------------------------------------------------------
    def reapprove(self, approval_id: str, approved_by: str, acknowledged_unknowns: list[str],
                  policyholder_confirmation: Evidence | None = None) -> GateRecord:
        """paused_terms_changed -> reapproval_required (old); a new ApprovalSnapshot is built from last_final_terms.
        A premium within the existing mandate reuses it (approved -> ready); a higher premium needs a new consent and mandate."""
        with self._lock:
            old, old_ctx = self._get(approval_id)
            if old.state != S.paused_terms_changed or old.last_final_terms is None:
                raise IllegalTransition(f"reapprove from {old.state.value}")
            missing = sorted(set(old.approval.acknowledged_unknowns) - set(acknowledged_unknowns))
            if missing:
                raise UnacknowledgedUnknowns(missing)
            evidence_id = None
            if old.approval.policyholder_confirmation_evidence_id is not None:  # the old approver was not the policyholder
                ok = (policyholder_confirmation is not None and policyholder_confirmation.confidence >= MIN_CONFIRMATION_CONFIDENCE
                      and policyholder_confirmation.source_type in (SourceType.user_input, SourceType.household_communication))
                if not ok:
                    raise PolicyholderNotConfirmed("the changed terms need a fresh policyholder confirmation")
                evidence_id = policyholder_confirmation.id
            final = old.last_final_terms
            now = self.now()
            new_approval = ApprovalSnapshot(
                approval_id=new_id("apr"), recommendation_id=old.approval.recommendation_id, candidate_id=old.approval.candidate_id,
                household_id=old.approval.household_id, terms=final.terms, terms_hash=terms_hash(final.terms),
                acknowledged_unknowns=sorted(set(acknowledged_unknowns)), max_payable_paise=final.terms.premium_paise,
                approved_by_member_token=approved_by, approved_at=now, expires_at=approval_expiry(now, final.terms.period_start),
                supersedes_approval_id=approval_id, policyholder_confirmation_evidence_id=evidence_id)
            self._move(old, S.reapproval_required, "superseded by a new approval", {"new_approval_id": new_approval.approval_id})
            ctx = _Ctx(request=old_ctx.request, proposal_id=old_ctx.proposal_id)  # same proposal: its final terms are what was re-approved
            new = self._register(new_approval, ctx)
            reuse = old_ctx.mandate_amount_paise is not None and new_approval.max_payable_paise <= old_ctx.mandate_amount_paise
            if reuse:
                new.consent_id, new.mandate_id = old.consent_id, old.mandate_id
                ctx.mandate_status, ctx.mandate_amount_paise = "active", old_ctx.mandate_amount_paise
                self._move(new, S.ready, "premium within the existing mandate: mandate reused")
        if not reuse:
            consent = self.payments.create_consent(new_approval.approval_id, new_approval.max_payable_paise, new_approval.terms_hash,
                                                   new_approval.expires_at, self.return_url)
            new.consent_id, ctx.consent_url = consent.consent_id, consent.consent_url
            self._move(new, S.consent_pending, "new consent requested: premium above the earlier mandate")
        return self.get(new_approval.approval_id)
```

- [ ] **Step 4: Run the tests**

Run: `cd services/core && uv run pytest tests/gate/test_reapprove.py -q`
Expected: `6 passed`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/machine.py services/core/tests/gate/test_reapprove.py
git commit -m "gate: re-approval with superseding snapshot and mandate reuse (S06.5d)"
```

---

### Task S06.6: Rail-slice CLI `python -m app.gate demo`

**Files:**
- Create: `services/core/app/gate/cli.py`, `services/core/app/gate/__main__.py`
- Create: `services/core/tests/gate/test_cli.py`

**Interfaces:**
- Consumes: `GateService`, `create_approval`, `FixtureRegistry`, `make_fakes`, `PaymentsClient`, `InsurerSimClient`, `builders` (`recommendation_a`, `policy_record_a`, `verification_task`, `evidence`).
- Produces:
  - `python -m app.gate demo --scenario match|room_rent_modified|port_underwriting_loading [--live] [--mode mock|fallback_checkout] [--reapprove] [--payments-url URL] [--sim-url URL]`. Exit 0 when the scenario ends in its expected state (`match`: `paid`; the other two: `paused_terms_changed`), else 1.
  - Default: in-process fakes, no network. `--live`: real payments (default `http://localhost:8100`, env `PAYMENTS_URL`) and insurer-sim (`http://localhost:8200`, env `INSURER_SIM_URL`); requires `GATE_HMAC_SECRET` equal to the payments service's value and calls `PUT /v1/_scenario` (insurer-sim needs `DEMO_MODE=1`). The payment mode is whatever the real payments service runs in (`PINE_MODE`); `--mode` only selects what the fakes imitate.
  - `cli.run_demo(scenario, *, live, mode, payments_url, sim_url, out, reapprove, sleep) -> DemoResult` (`.record`, `.execute_calls`, `.reapproved`, `.ok`).
  - The demo approves as MEMBER_03 with fixture voice evidence from the policyholder MEMBER_01 on the household A recommendation (`cand_FIXTURE_MIG`, Super Star 10L).

- [ ] **Step 1: Write the failing test**

`services/core/tests/gate/test_cli.py`:

```python
import io
import os
import subprocess
import sys
from pathlib import Path
import pytest
from app.contracts.gate import GateState
from app.gate.cli import main, run_demo

CORE = Path(__file__).resolve().parents[2]

def demo(scenario, **kw):
    buf = io.StringIO()
    return run_demo(scenario, out=buf, **kw), buf.getvalue()

def test_match_ends_paid_with_exactly_one_execute_call():  # S06 acceptance 10
    result, text = demo("match")
    assert result.ok and result.record.state == GateState.paid and result.execute_calls == 1
    assert "receipt: pay_FAKE0001 succeeded ₹52,000 mode=mock" in text and "simulated policy: SIM-POL-0001" in text

def test_room_rent_modified_pauses_with_the_diff_printed_and_no_execute():  # S06 acceptance 10
    result, text = demo("room_rent_modified")
    assert result.ok and result.record.state == GateState.paused_terms_changed and result.execute_calls == 0
    assert "[material/worse] Room eligibility changed: Any room → Single private A/C room" in text
    assert "[informational/better] Premium: ₹52,000 → ₹48,360 (₹3,640 lower)" in text
    assert "payment was NOT attempted" in text

def test_port_underwriting_loading_pauses_and_reapproval_needs_a_new_consent():
    result, text = demo("port_underwriting_loading", reapprove=True)
    assert result.ok and result.execute_calls == 0
    assert result.reapproved.state == GateState.consent_pending and "new consent required" in text

def test_room_rent_reapproval_reuses_the_mandate():
    result, text = demo("room_rent_modified", reapprove=True)
    assert result.reapproved.state == GateState.ready and "existing mandate reused" in text

def test_fallback_checkout_mode_prints_the_checkout_url_and_pays():
    result, text = demo("match", mode="fallback_checkout")
    assert result.record.state == GateState.paid and "https://checkout.fake/1" in text and "mode=fallback_checkout" in text

def test_main_exit_codes(capsys):
    assert main(["demo", "--scenario", "match"]) == 0
    assert "payments received 1 execute call(s)" in capsys.readouterr().out
    assert main(["demo", "--scenario", "room_rent_modified"]) == 0
    assert "payments received 0 execute call(s)" in capsys.readouterr().out

def test_module_entry_point_runs_as_a_subprocess():
    proc = subprocess.run([sys.executable, "-m", "app.gate", "demo", "--scenario", "room_rent_modified"], cwd=CORE,
                          capture_output=True, text=True, env={**os.environ, "PYTHONPATH": str(CORE)})
    assert proc.returncode == 0, proc.stderr
    assert "paused_terms_changed" in proc.stdout

def test_unknown_scenario_is_rejected():
    with pytest.raises(SystemExit) as e:
        main(["demo", "--scenario", "nope"])
    assert e.value.code == 2

def test_live_requires_the_shared_secret(monkeypatch):
    monkeypatch.delenv("GATE_HMAC_SECRET", raising=False)
    with pytest.raises(SystemExit):
        run_demo("match", live=True, out=io.StringIO())

@pytest.mark.skipif(not os.environ.get("RAIL_LIVE"), reason="set RAIL_LIVE=1 with payments :8100 and insurer-sim :8200 running (DEMO_MODE=1)")
@pytest.mark.parametrize("scenario,state", [("match", GateState.paid), ("room_rent_modified", GateState.paused_terms_changed),
                                            ("port_underwriting_loading", GateState.paused_terms_changed)])
def test_live_demo_against_the_real_services(scenario, state):  # S06 acceptance 10 against S07 and S10
    result, _ = demo(scenario, live=True, sleep=lambda s: None)
    assert result.record.state == state
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd services/core && uv run pytest tests/gate/test_cli.py -q`
Expected: collection error `ModuleNotFoundError: No module named 'app.gate.cli'`.

- [ ] **Step 3: Implement**

`services/core/app/gate/cli.py`:

```python
"""Rail-slice CLI: `python -m app.gate demo --scenario match|room_rent_modified|port_underwriting_loading [--live] [--mode ...]`.
Takes the household A fixture recommendation through approval, consent, mandate, final-terms recheck, then pay or pause.
Without --live it runs against the in-process fakes (app.gate.fakes). With --live it talks to payments (:8100) and insurer-sim (:8200)."""
import argparse
import os
import sys
import time
from dataclasses import dataclass
from typing import TextIO
from app import clock
from app.contracts import builders
from app.contracts.common import SourceType
from app.contracts.gate import GateRecord, GateState
from app.gate.clients import InsurerSimClient, PaymentsClient, QuoteRequest
from app.gate.diff import format_rupees
from app.gate.fakes import FakePayments, make_fakes
from app.gate.fixture_registry import FixtureRegistry
from app.gate.machine import GateService
from app.gate.snapshot import create_approval

SCENARIOS = ("match", "room_rent_modified", "port_underwriting_loading")
EXPECTED = {"match": {GateState.paid, GateState.memory_updated}, "room_rent_modified": {GateState.paused_terms_changed},
            "port_underwriting_loading": {GateState.paused_terms_changed}}
ACK = ["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"]

@dataclass
class DemoResult:
    scenario: str
    record: GateRecord
    execute_calls: int | None   # known only for the in-process fakes
    reapproved: GateRecord | None = None

    @property
    def ok(self) -> bool:
        return self.record.state in EXPECTED[self.scenario]

def demo_approval(now: str):
    """MEMBER_03 (the daughter who manages the policy) approves; the policyholder MEMBER_01 confirmed by voice (fixture evidence)."""
    evidence = builders.evidence("ev_VOICE_1", SourceType.household_communication).model_copy(update={"confidence": 0.9})
    return create_approval(builders.recommendation_a(), "cand_FIXTURE_MIG", "MEMBER_03", ACK, now, "MEMBER_01", evidence,
                           builders.policy_record_a(), FixtureRegistry(), verification=builders.verification_task())

def _money(paise: int) -> str:
    return format_rupees(paise)

def run_demo(scenario: str, *, live: bool = False, mode: str = "mock", payments_url: str = "http://localhost:8100",
             sim_url: str = "http://localhost:8200", out: TextIO = sys.stdout, reapprove: bool = False,
             sleep=time.sleep) -> DemoResult:
    def say(line: str = "") -> None:
        print(line, file=out)

    fake_pay: FakePayments | None = None
    if live:
        if not os.environ.get("GATE_HMAC_SECRET"):
            raise SystemExit("GATE_HMAC_SECRET must be set for --live (it must equal the payments service's value)")
        payments, sim, wait = PaymentsClient(payments_url), InsurerSimClient(sim_url), sleep
        sim.set_scenario(scenario)
    else:
        os.environ.setdefault("GATE_HMAC_SECRET", "demo-gate-secret-not-for-production")
        fake_pay, fake_sim = make_fakes(mode, scenario)
        payments, sim, wait = fake_pay.client(), fake_sim.client(), (lambda s: None)

    def audit(event: dict) -> None:
        if event["type"] == "payment.initiated":
            say(f"  open this checkout URL and pay: {event['data']['checkout_url']}")

    svc = GateService(payments, sim, sleep=wait, audit=audit)
    approval = demo_approval(clock.now_iso())
    t = approval.terms
    say(f"scenario: {scenario}   mode: {'live services' if live else 'in-process fakes'} ({mode})")
    say(f"approval {approval.approval_id}: {t.product_id} {_money(t.sum_insured_paise)} cover, premium {_money(t.premium_paise)}, "
        f"approved by {approval.approved_by_member_token}, policyholder confirmation {approval.policyholder_confirmation_evidence_id}")
    svc.start(approval, QuoteRequest.for_approval(approval, "persona_a"))
    say(f"consent requested: {svc.consent_url(approval.approval_id)}")
    svc.await_consent(approval.approval_id, timeout_s=180.0 if live else 30.0)
    svc.await_mandate(approval.approval_id)
    say("consent granted, mandate ready; re-checking final terms with the insurer")
    rec = svc.execute(approval.approval_id)
    say(f"state: {rec.state.value}")
    if rec.last_diff:
        for c in rec.last_diff.changes:
            say(f"  [{c.severity.value}/{c.direction.value}] {c.message}")
    if rec.state == GateState.paused_terms_changed:
        say("payment was NOT attempted")
    if rec.receipt:
        say(f"receipt: {rec.receipt.payment_id} {rec.receipt.status} {_money(rec.receipt.amount_paise)} mode={rec.receipt.mode}")
    issuance = svc.issuance(approval.approval_id)
    if issuance:
        say(f"simulated policy: {issuance.simulated_policy_ref} {issuance.period_start} to {issuance.period_end}")
    again = None
    if reapprove and rec.state == GateState.paused_terms_changed:
        again = svc.reapprove(approval.approval_id, "MEMBER_03", ACK,
                              builders.evidence("ev_VOICE_2", SourceType.household_communication).model_copy(update={"confidence": 0.9}))
        need = "new consent required" if again.state == GateState.consent_pending else "existing mandate reused"
        say(f"re-approval {again.approval.approval_id} for {_money(again.approval.max_payable_paise)}: {again.state.value} ({need})")
    return DemoResult(scenario=scenario, record=rec, execute_calls=fake_pay.execute_calls if fake_pay else None, reapproved=again)

def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m app.gate")
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("demo", help="run the household A rail-slice demo")
    d.add_argument("--scenario", choices=SCENARIOS, required=True)
    d.add_argument("--live", action="store_true", help="use the real payments (:8100) and insurer-sim (:8200) services")
    d.add_argument("--mode", choices=("mock", "fallback_checkout"), default=os.environ.get("PINE_MODE", "mock"),
                   help="payment mode the fakes imitate; the real services use their own PINE_MODE")
    d.add_argument("--reapprove", action="store_true", help="after a pause, re-approve the new terms")
    d.add_argument("--payments-url", default=os.environ.get("PAYMENTS_URL", "http://localhost:8100"))
    d.add_argument("--sim-url", default=os.environ.get("INSURER_SIM_URL", "http://localhost:8200"))
    args = ap.parse_args(argv)
    result = run_demo(args.scenario, live=args.live, mode=args.mode, payments_url=args.payments_url, sim_url=args.sim_url,
                      reapprove=args.reapprove)
    if result.execute_calls is not None:
        print(f"payments received {result.execute_calls} execute call(s)")
    return 0 if result.ok else 1
```

`services/core/app/gate/__main__.py`:

```python
import sys
from app.gate.cli import main

sys.exit(main())
```

- [ ] **Step 4: Run the tests and the demo**

Run: `cd services/core && uv run pytest tests/gate/test_cli.py -q`
Expected: `9 passed, 3 skipped` (the three live tests skip without `RAIL_LIVE`).

Run: `cd services/core && uv run python -m app.gate demo --scenario room_rent_modified --reapprove`
Expected output includes `state: paused_terms_changed`, `[material/worse] Room eligibility changed: Any room → Single private A/C room`, `[informational/better] Premium: ₹52,000 → ₹48,360 (₹3,640 lower)`, `payment was NOT attempted`, `existing mandate reused`, and `payments received 0 execute call(s)`.

Run: `cd services/core && uv run python -m app.gate demo --scenario match`
Expected: `state: paid`, `receipt: pay_FAKE0001 succeeded ₹52,000 mode=mock`, `payments received 1 execute call(s)`.

Full suite: `cd services/core && uv run pytest -q` expected `369 passed, 3 skipped`.

- [ ] **Step 5: Verify and commit**

Run: `make test && make contracts-check`.

```bash
git add services/core/app/gate/cli.py services/core/app/gate/__main__.py services/core/tests/gate/test_cli.py
git commit -m "gate: rail-slice demo CLI with in-process fakes and a --live switch (S06.6)"
```

- [ ] **Step 6: Live run (after S07 and S10 exist, needs `.env`; not a commit step)**

1. Start payments and insurer-sim with the same `GATE_HMAC_SECRET`, `PINE_MODE=mock`, and insurer-sim `DEMO_MODE=1` (`make dev`).
2. `cd services/core && GATE_HMAC_SECRET=<same value> RAIL_LIVE=1 uv run pytest tests/gate/test_cli.py -q` expects the three live cases to pass: `match` reaches `paid` after one execute; the other two reach `paused_terms_changed` and payments logged zero execute calls.
3. Fallback checkout: restart payments with `PINE_MODE=fallback_checkout` and real keys, then `uv run python -m app.gate demo --scenario match --live`. The CLI prints the hosted-checkout URL; pay with the Pine UAT test card from the S07 README (never in code or output), and the run ends `paid` with the simulated policy line. Keep captured output under gitignored `evidence/`.

---

## Self-review

**Spec coverage.**
- S06 section 2 interfaces: `build_comparable_terms`, `create_approval` (S06.1, S06.4), `diff_terms` (S06.2), `GateService.start/on_consent/on_mandate_active/execute/reapprove/cancel` (S06.5b to d), clients (S06.5a), token (S06.3). Section 3 construction and sorting: S06.1 plus vectors. Section 4 diff rules: S06.2, one test per table row. Section 5: transition table with an illegal-pair test per pair, audit on every move, mandatory recheck, amount guard, mandate reuse, concurrency 409. Section 6 token: S06.3 with the interfaces-sheet format. Section 7 tests 1 to 10: see the acceptance map. Section 8 (do not build): no partial payments, instalments, refunds, auto re-approval, or a pay path without recheck.
- Interfaces sheet: fallback flow (202 pending, polling, issuance read), `GateState` transitions, both vector files at their exact names, `--live` flag, in-process fakes for tests, `AMOUNT_EXCEEDS_RAIL_CAP` surfaced (`test_mandate_over_the_rail_cap_surfaces_the_payments_error`), 403 with no outbound call (`test_execute_with_a_tampered_or_mismatched_token_is_403`).
- R1 policyholder rule: covered including the declined, weak, mismatched and missing-task cases.

**Placeholder scan.** Every code block was run in a scratch copy of the repo in exactly the task order above (S06.1, S06.2, S06.3, S06.4, S06.5a to d, S06.6): each task's tests passed at its own step, the vector files regenerated byte-identical, and the whole suite finished `369 passed, 3 skipped`. No TODOs, no "similar to above". The only non-code steps are the manual live run and the `pyproject.toml` one-line edit, both with exact instructions.

**Type and name consistency.** `AssemblyInputs`/`MemberAges` (S06.1) are the vector input model. `errors` are all declared in S06.1 and reused unchanged in later tasks. `QuoteRequest.for_approval(approval, persona_id)`, `ExecuteRequest`, `Issuance` are defined in S06.5a and used by `machine.py`, `helpers.py` and `cli.py` with the same names. `TRANSITIONS`, `IN_FLIGHT`, `POLL_TIMEOUT_S` (S06.5b) are referenced by S06.5c tests. `GateService.now` is an ISO-string callable everywhere; `create_approval(now: str)` matches. Vector paths resolve to the repo `fixtures/` directory from `app/gate/`.

**Open items.** The real S07 and S10 endpoints are not yet built; the fakes follow the interfaces sheet, so any drift there shows up first in the opt-in live test. `GET /mandates/:id` is used from S07 spec section 2 (the sheet omits it; the client uses it only outside `fallback_checkout`).
