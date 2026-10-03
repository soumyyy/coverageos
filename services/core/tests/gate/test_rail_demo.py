import json
import time
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.rail_demo import RailDemo, StartRun
from app.gate.errors import IllegalTransition
from app.gate.fakes import make_fakes
from app.gate.machine import GateService


@pytest.fixture
def rig(tmp_path, monkeypatch):
    monkeypatch.setenv("GATE_HMAC_SECRET", "rail-demo-test-secret")
    pay, sim = make_fakes()
    service = RailDemo(pay.client(), sim.client(), mode="mock", path=tmp_path / "state.json",
                       return_url="http://localhost:3100/sandbox-checkout", sleep=lambda s: None)
    return service, pay, sim


def start(service, scenario="match", key=None):
    return service.start(StartRun(request_id=key or uuid4(), scenario=scenario, acknowledge_fixture=True))


def finished(service, run):
    for _ in range(200):
        if not service.view(run)["busy"]: return service.view(run)
        time.sleep(.005)
    raise AssertionError("worker did not finish")


def test_execution_requires_granted_consent(rig):
    service, pay, _ = rig
    run = start(service)["run_id"]
    with pytest.raises(IllegalTransition): service.execute(run)
    assert pay.execute_calls == 0


def test_matching_terms_pay_once_and_emit_simulated_issuance(rig):
    service, pay, _ = rig
    run = start(service)["run_id"]
    assert service.refresh(run)["state"] == "ready"
    service.execute(run)
    result = finished(service, run)
    assert result["state"] == "paid" and result["receipt"]["status"] == "succeeded"
    assert result["issuance"]["simulated_policy_ref"]
    assert pay.execute_calls == 1
    with pytest.raises(IllegalTransition): service.execute(run)
    assert pay.execute_calls == 1


def test_changed_terms_cannot_reach_payment(rig):
    service, pay, _ = rig
    run = start(service, "room_rent_modified")["run_id"]
    service.refresh(run)
    service.execute(run)
    result = finished(service, run)
    assert result["state"] == "paused_terms_changed"
    assert not result["diff"]["matched"] and result["receipt"] is None
    assert pay.execute_calls == 0
    with pytest.raises(IllegalTransition): service.execute(run)


def test_repeated_start_preserves_one_consent_and_id(rig):
    service, pay, _ = rig
    key = uuid4()
    first = start(service, key=key)
    assert start(service, key=key)["run_id"] == first["run_id"]
    assert len(pay.consent_requests) == 1
    assert json.loads(service.path.read_text())["keys"][str(key)] == first["run_id"]
    assert service.path.stat().st_mode & 0o777 == 0o600


def test_restart_restores_the_ready_run_without_new_consent(rig):
    service, pay, sim = rig
    key = uuid4()
    run = start(service, key=key)["run_id"]
    service.refresh(run)
    recovered = RailDemo(pay.client(), sim.client(), mode="mock", path=service.path,
                         return_url="http://localhost:3100/sandbox-checkout", sleep=lambda s: None)
    assert start(recovered, key=key)["run_id"] == run
    recovered.execute(run)
    assert finished(recovered, run)["state"] == "paid"
    assert pay.execute_calls == 1 and len(pay.consent_requests) == 1


def test_pending_checkout_recovers_original_order_without_second_execute(tmp_path, monkeypatch):
    monkeypatch.setenv("GATE_HMAC_SECRET", "rail-demo-test-secret")
    pay, sim = make_fakes("fallback_checkout", checkout_outcome="pending")
    service = RailDemo(pay.client(), sim.client(), mode="fallback_checkout", path=tmp_path / "state.json",
                       return_url="http://localhost:3100/sandbox-checkout", sleep=lambda s: None)
    run = start(service)["run_id"]
    service.refresh(run)
    service.execute(run)
    first = finished(service, run)
    assert first["state"] == "paying" and first["checkout_url"]
    pay.checkout_outcome = "succeeded"
    recovered = RailDemo(pay.client(), sim.client(), mode="fallback_checkout", path=service.path,
                         return_url="http://localhost:3100/sandbox-checkout", sleep=lambda s: None)
    recovered.execute(run)
    second = finished(recovered, run)
    assert second["state"] == "paid"
    assert second["receipt"]["payment_id"] == first["receipt"]["payment_id"]
    assert pay.execute_calls == 1


def test_checkpoint_recovers_pre_payment_recheck_without_executing(rig):
    service, pay, sim = rig
    run = start(service)["run_id"]
    service.refresh(run)
    checkpoint = service.gate.checkpoint()
    checkpoint["runs"][run]["record"]["state"] = "matched"
    recovered = GateService(pay.client(), sim.client())
    recovered.restore(checkpoint)
    assert recovered.get(run).state.value == "ready"
    assert pay.execute_calls == 0


def test_disabled_and_unauthenticated_demo_cannot_create_runs(monkeypatch):
    monkeypatch.delenv("DEMO_MODE", raising=False)
    client = TestClient(app)
    assert client.get("/demo/checkout/info").status_code == 404
    monkeypatch.setenv("DEMO_MODE", "1")
    monkeypatch.setenv("COVERAGE_RAIL_DEMO_KEY", "operator-test-key")
    assert client.get("/demo/checkout/info").status_code == 403


def test_browser_cannot_supply_amount_or_gate_token(rig, monkeypatch):
    service, pay, _ = rig
    monkeypatch.setenv("DEMO_MODE", "1")
    monkeypatch.setenv("COVERAGE_RAIL_DEMO_KEY", "operator-test-key")
    app.state.rail_demo = service
    try:
        client = TestClient(app)
        response = client.post("/demo/checkout/runs", headers={"x-coverage-demo-key": "operator-test-key"},
                               json={"request_id": str(uuid4()), "scenario": "match", "acknowledge_fixture": True,
                                     "amount_paise": 1, "gate_token": "browser-made"})
        assert response.status_code == 422 and pay.execute_calls == 0 and not pay.consent_requests
    finally:
        del app.state.rail_demo


def test_cancelled_run_cannot_execute(rig):
    service, pay, _ = rig
    run = start(service)["run_id"]
    assert service.cancel(run)["state"] == "cancelled"
    with pytest.raises(IllegalTransition): service.execute(run)
    assert pay.execute_calls == 0
