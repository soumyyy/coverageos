import httpx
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

def test_consent_creation_failure_leaves_the_old_record_paused_and_no_orphan():
    rig = paused("port_underwriting_loading")
    old_id = rig.approval.approval_id
    good = rig.svc.payments
    def down(*a, **k):
        raise httpx.ConnectError("payments down")
    rig.svc.payments.create_consent = down
    with pytest.raises(httpx.ConnectError):
        rig.svc.reapprove(old_id, "MEMBER_03", ACK, evidence())
    assert rig.svc.get(old_id).state == GateState.paused_terms_changed
    assert len(rig.svc._records) == 1  # no new record stranded in `approved`
    del good.create_consent  # payments is back: the same re-approval now succeeds
    new = rig.svc.reapprove(old_id, "MEMBER_03", ACK, evidence())
    assert new.state == GateState.consent_pending and rig.svc.get(old_id).state == GateState.reapproval_required
