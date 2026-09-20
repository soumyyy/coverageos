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
