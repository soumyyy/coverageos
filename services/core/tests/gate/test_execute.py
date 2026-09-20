import threading
import httpx
import pytest
from app.contracts.gate import GateState, TermDiff
from app.gate import machine
from app.gate.clients import PaymentsClient, QuoteRequest
from app.gate.errors import ExecuteInProgress, GateTokenInvalid, IllegalTransition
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

# ---- liveness: unexpected exceptions never strand a record -------------------------------------------------------------
def test_unexpected_error_during_recheck_returns_to_ready_and_a_retry_pays(monkeypatch):
    rig = Rig("match")
    rig.ready()
    real = machine.diff_terms
    monkeypatch.setattr(machine, "diff_terms", lambda a, f: (_ for _ in ()).throw(RuntimeError("boom")))
    with pytest.raises(RuntimeError):
        rig.svc.execute(rig.approval.approval_id)
    rec = rig.svc.get(rig.approval.approval_id)
    assert rec.state == GateState.ready and rig.pay.execute_calls == 0
    failed = [e for e in rig.svc.audit_log if e["type"] == "gate.ready" and e["data"].get("error") == "RuntimeError"]
    assert len(failed) == 1
    monkeypatch.setattr(machine, "diff_terms", real)
    assert rig.svc.execute(rig.approval.approval_id).state == GateState.paid and rig.pay.execute_calls == 1

def test_malformed_insurer_reply_returns_to_ready():
    rig = Rig("match")
    rig.ready()
    rig.sim.tamper = lambda final: (_ for _ in ()).throw(ValueError("bad"))  # handler error surfaces as a 500 from the transport
    with pytest.raises(Exception):
        rig.svc.execute(rig.approval.approval_id)
    assert rig.svc.get(rig.approval.approval_id).state == GateState.ready and rig.pay.execute_calls == 0

def test_missing_gate_secret_does_not_strand_the_record(monkeypatch):
    rig = Rig("match")
    rig.ready()
    monkeypatch.delenv("GATE_HMAC_SECRET")
    with pytest.raises(GateTokenInvalid):
        rig.svc.execute(rig.approval.approval_id)
    assert rig.svc.get(rig.approval.approval_id).state == GateState.ready and rig.pay.execute_calls == 0
    monkeypatch.setenv("GATE_HMAC_SECRET", "unit-test-gate-secret")
    assert rig.svc.execute(rig.approval.approval_id).state == GateState.paid

def _garbled_execute(rig):
    """payments really executes (and counts) the call, but core receives a 200 it cannot parse."""
    def handler(request):
        resp = rig.pay.handle(request)
        if request.method == "POST" and request.url.path == "/payments/execute":
            return httpx.Response(200, json={"unexpected": True})
        return resp
    rig.svc.payments = PaymentsClient("http://payments.test", transport=httpx.MockTransport(handler))

def test_unknown_payment_outcome_stays_paying_and_poll_reconciles_without_a_receipt():
    rig = Rig("match")
    rig.ready()
    _garbled_execute(rig)
    with pytest.raises(Exception):
        rig.svc.execute(rig.approval.approval_id)
    rec = rig.svc.get(rig.approval.approval_id)
    assert rec.state == GateState.paying and rec.receipt is None and rig.pay.execute_calls == 1  # no automatic second call
    assert [e for e in rig.svc.audit_log if e["type"] == "payment.outcome_unknown"]
    with pytest.raises(ExecuteInProgress):  # a fresh execute must not start a second order
        rig.svc.execute(rig.approval.approval_id)
    assert rig.pay.execute_calls == 1
    rig.svc.payments = rig.pay.client()
    assert rig.svc.poll_payment(rig.approval.approval_id).state == GateState.paid
    assert rig.pay.execute_calls == 2 and len(rig.pay.by_key) == 1  # replayed with the same idempotency key: one order
