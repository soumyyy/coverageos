import io
import os
import subprocess
import sys
from pathlib import Path
import pytest
from app.contracts.gate import GateState
from app.gate.cli import main, run_demo

CORE = Path(__file__).resolve().parents[2]

def demo(scenario, **kw):
    buf = io.StringIO()
    return run_demo(scenario, out=buf, **kw), buf.getvalue()

def test_match_ends_paid_with_exactly_one_execute_call():  # S06 acceptance 10
    result, text = demo("match")
    assert result.ok and result.record.state == GateState.paid and result.execute_calls == 1
    assert "receipt: pay_FAKE0001 succeeded ₹52,000 mode=mock" in text and "simulated policy: SIM-POL-0001" in text

def test_room_rent_modified_pauses_with_the_diff_printed_and_no_execute():  # S06 acceptance 10
    result, text = demo("room_rent_modified")
    assert result.ok and result.record.state == GateState.paused_terms_changed and result.execute_calls == 0
    assert "[material/worse] Room eligibility changed: Any room → Single private A/C room" in text
    assert "[informational/better] Premium: ₹52,000 → ₹48,360 (₹3,640 lower)" in text
    assert "payment was NOT attempted" in text

def test_port_underwriting_loading_pauses_and_reapproval_needs_a_new_consent():
    result, text = demo("port_underwriting_loading", reapprove=True)
    assert result.ok and result.execute_calls == 0
    assert result.reapproved.state == GateState.consent_pending and "new consent required" in text

def test_room_rent_reapproval_reuses_the_mandate():
    result, text = demo("room_rent_modified", reapprove=True)
    assert result.reapproved.state == GateState.ready and "existing mandate reused" in text

def test_fallback_checkout_mode_prints_the_checkout_url_and_pays():
    result, text = demo("match", mode="fallback_checkout")
    assert result.record.state == GateState.paid and "https://checkout.fake/1" in text and "mode=fallback_checkout" in text

def test_main_exit_codes(capsys):
    assert main(["demo", "--scenario", "match"]) == 0
    assert "payments received 1 execute call(s)" in capsys.readouterr().out
    assert main(["demo", "--scenario", "room_rent_modified"]) == 0
    assert "payments received 0 execute call(s)" in capsys.readouterr().out

def test_module_entry_point_runs_as_a_subprocess():
    proc = subprocess.run([sys.executable, "-m", "app.gate", "demo", "--scenario", "room_rent_modified"], cwd=CORE,
                          capture_output=True, text=True, env={**os.environ, "PYTHONPATH": str(CORE)})
    assert proc.returncode == 0, proc.stderr
    assert "paused_terms_changed" in proc.stdout

def test_unknown_scenario_is_rejected():
    with pytest.raises(SystemExit) as e:
        main(["demo", "--scenario", "nope"])
    assert e.value.code == 2

def test_live_requires_the_shared_secret(monkeypatch):
    monkeypatch.delenv("GATE_HMAC_SECRET", raising=False)
    with pytest.raises(SystemExit):
        run_demo("match", live=True, out=io.StringIO())

@pytest.mark.skipif(not os.environ.get("RAIL_LIVE"), reason="set RAIL_LIVE=1 with payments :8100 and insurer-sim :8200 running (DEMO_MODE=1)")
@pytest.mark.parametrize("scenario,state", [("match", GateState.paid), ("room_rent_modified", GateState.paused_terms_changed),
                                            ("port_underwriting_loading", GateState.paused_terms_changed)])
def test_live_demo_against_the_real_services(scenario, state):  # S06 acceptance 10 against S07 and S10
    result, _ = demo(scenario, live=True, sleep=lambda s: None)
    assert result.record.state == state
