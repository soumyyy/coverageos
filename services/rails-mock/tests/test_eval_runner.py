"""Eval configuration and CLI evidence capture, using the real app in-process."""
import json

import httpx
import pytest

from evals.run_case import CASES, load_case, main
from railsmock.scenarios import TARGETS, allowed
from tests.conftest import ADMIN

CASES_DATA = json.loads(CASES.read_text())


@pytest.fixture
def http(client):
    def send(request: httpx.Request) -> httpx.Response:
        response = client.request(request.method, request.url.path, headers=dict(request.headers),
                                  content=request.content)
        return httpx.Response(response.status_code, content=response.content, headers=response.headers)

    with httpx.Client(base_url="http://testserver", transport=httpx.MockTransport(send)) as transport:
        yield transport


def test_case_schema_and_valid_scenarios():
    assert [c["id"] for c in CASES_DATA] == [f"E{i:02}" for i in range(1, 11)]
    for case in CASES_DATA:
        assert case["title"] and case["whatsapp_inputs"]
        assert set(case["expect"]) == {"must_call", "must_not_call", "final_state"}
        for scenario in case["scenarios"]:
            assert scenario["target"] in TARGETS
            assert scenario["scenario"] in allowed(scenario["target"])
            assert type(scenario["remaining"]) is int and scenario["remaining"] > 0
        for item in case["whatsapp_inputs"]:
            assert item["type"] in ("text", "voice_text")
            assert item["from_role"] in ("policyholder", "helper")
            assert item["text"]


@pytest.mark.parametrize("case", CASES_DATA, ids=lambda case: case["id"])
def test_cli_applies_cases_and_snapshots(case, http, client, tmp_path, capsys):
    client.post("/_mock/scenarios", headers=ADMIN,
                json={"target": "policy.issue", "scenario": "server_error", "remaining": 2})
    assert main([case["id"], "--base-url", "http://testserver", "--admin-key", "k-admin",
                 "--reset", "--snapshot", str(tmp_path)], client=http) == 0
    active = client.get("/_mock/scenarios", headers=ADMIN).json()["active"]
    expected = {s["target"]: {"scenario": s["scenario"], "remaining": s["remaining"]}
                for s in case["scenarios"] if s["scenario"] != "ok"}
    assert active == expected
    files = list(tmp_path.glob(f"{case['id']}-*Z.json"))
    assert len(files) == 1
    evidence = json.loads(files[0].read_text())
    assert evidence["state"] == client.get("/_mock/state", headers=ADMIN).json()
    assert evidence["events"] == client.get("/_mock/events", headers=ADMIN).json()
    output = capsys.readouterr().out
    assert "k-admin" not in output and "k-admin" not in files[0].read_text()
    assert all(item["text"] in output for item in case["whatsapp_inputs"])


def test_capture_only_preserves_scenarios_and_uses_env(http, client, monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("MOCK_BASE_URL", "http://testserver")
    monkeypatch.setenv("MOCK_ADMIN_KEY", "k-admin")
    client.post("/_mock/scenarios", headers=ADMIN,
                json={"target": "pine.pay", "scenario": "pending", "remaining": 1})
    before = client.get("/_mock/state", headers=ADMIN).json()
    assert main(["E05", "--capture-only", "--snapshot", str(tmp_path)], client=http) == 0
    evidence = json.loads(next(tmp_path.glob("*.json")).read_text())
    assert evidence["state"] == before
    assert evidence["phase"] == "capture_only"
    assert "Send on real WhatsApp" not in capsys.readouterr().out


def test_auth_failure_does_not_leak_secret(http, capsys):
    secret = "secret-never-print"
    assert main(["E05", "--base-url", "http://testserver", "--admin-key", secret], client=http) == 1
    assert secret not in capsys.readouterr().out


def test_unknown_case():
    with pytest.raises(ValueError, match="Unknown case"):
        load_case("E11")


@pytest.mark.parametrize("extra", [["--capture-only"], ["--capture-only", "--reset", "--snapshot", "/tmp"],
                                   ["--base-url", "https://user:secret@example.com"]])
def test_invalid_options(http, extra, capsys):
    with pytest.raises(SystemExit) as exc:
        main(["E05", "--base-url", "http://testserver", "--admin-key", "k-admin", *extra], client=http)
    assert exc.value.code == 2
    assert "secret" not in capsys.readouterr().err


def test_kb_documents_match_mock_quotes(tmp_path):
    from evals import build_kb
    build_kb.main(str(tmp_path))
    quotes = (tmp_path / "coverage-kb-2-renewal-quotes.md").read_text()
    for ref in ("q_renew_suraksha_floater", "q_migrate_suraksha_plus", "q_port_nirmal_arogya", "q_port_sahyog_senior"):
        assert ref in quotes
    assert "₹44,200" in quotes and "sha256:" in quotes
    assert "Room rent limit per day: ₹5,000" in (tmp_path / "coverage-kb-1-household-and-policy.md").read_text()
