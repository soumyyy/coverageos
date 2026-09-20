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
