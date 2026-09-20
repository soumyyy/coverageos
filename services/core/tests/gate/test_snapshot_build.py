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

def test_unknown_cumulative_bonus_is_refused_when_the_bonus_is_carried():
    policy = builders.policy_record_a()
    policy.schedule.cumulative_bonus_paise = Fact(value=None, status=FactStatus.unknown)
    with pytest.raises(TermsNotVerified):
        build_comparable_terms(builders.recommendation_a(), "cand_FIXTURE_MIG", policy, FixtureRegistry())

def test_registry_misses_are_terms_not_verified():
    class Empty(FixtureRegistry):
        def __init__(self):
            super().__init__()
            self._products, self._quotes = {}, {}
    with pytest.raises(TermsNotVerified):
        build_comparable_terms(builders.recommendation_a(), "cand_FIXTURE_MIG", builders.policy_record_a(), Empty())
    only_quotes = FixtureRegistry()
    only_quotes._products = {}
    with pytest.raises(TermsNotVerified):
        build_comparable_terms(builders.recommendation_a(), "cand_FIXTURE_MIG", builders.policy_record_a(), only_quotes)
    no_quotes = FixtureRegistry()
    no_quotes._quotes = {}
    with pytest.raises(TermsNotVerified):
        build_comparable_terms(builders.recommendation_a(), "cand_FIXTURE_MIG", builders.policy_record_a(), no_quotes)
