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
