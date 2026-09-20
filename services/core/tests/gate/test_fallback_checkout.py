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
