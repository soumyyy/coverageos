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
    ev = builders.evidence("ev_INPERSON_1", SourceType.user_input).model_copy(update={"confidence": 1.0})
    assert make(by="MEMBER_03", evidence=ev).policyholder_confirmation_evidence_id == "ev_INPERSON_1"

def test_other_evidence_types_do_not_count():
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03", evidence=builders.evidence("ev_X", SourceType.official_cis))

def test_policyholder_needs_no_confirmation():  # S06 acceptance 9
    assert make(by="MEMBER_01").policyholder_confirmation_evidence_id is None

@pytest.mark.parametrize("confidence", [0.0, 0.79])
def test_in_person_evidence_below_the_voice_threshold_is_refused(confidence):
    ev = builders.evidence("ev_INPERSON_2", SourceType.user_input).model_copy(update={"confidence": confidence})
    with pytest.raises(PolicyholderNotConfirmed):
        make(by="MEMBER_03", evidence=ev)

def test_in_person_evidence_at_the_threshold_is_accepted():
    ev = builders.evidence("ev_INPERSON_3", SourceType.user_input).model_copy(update={"confidence": 0.8})
    assert make(by="MEMBER_03", evidence=ev).policyholder_confirmation_evidence_id == "ev_INPERSON_3"
