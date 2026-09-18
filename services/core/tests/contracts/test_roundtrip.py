import pytest
from pydantic import ValidationError
from app.contracts import builders
from app.contracts.common import Evidence

@pytest.mark.parametrize("name", sorted(builders.EXAMPLES))
def test_roundtrip(name):
    model = builders.EXAMPLES[name]()
    again = type(model).model_validate_json(model.model_dump_json())
    assert again == model
    assert again.model_dump(mode="json") == model.model_dump(mode="json")

def test_extra_keys_forbidden():
    data = builders.evidence().model_dump(mode="json")
    data["surprise"] = 1
    with pytest.raises(ValidationError):
        Evidence.model_validate(data)

def test_tier_a_fields_exist_on_policy_terms():
    from app.contracts.terms import TIER_A_FIELDS, PolicyTerms
    assert len(TIER_A_FIELDS) == 14
    assert set(TIER_A_FIELDS) <= set(PolicyTerms.model_fields)

def test_s00_4_examples_registered():
    for name in ["MaskedDocument", "PolicySchedule", "Household", "PolicyRecord", "ContinuityReport"]:
        assert name in builders.EXAMPLES

def test_s00_5_examples_registered():
    for name in ["Candidate", "Recommendation", "ComparableTerms", "ApprovalSnapshot", "FinalTerms",
                 "TermDiff", "GateRecord", "Receipt", "AuditEvent", "Job", "VerificationTask"]:
        assert name in builders.EXAMPLES
