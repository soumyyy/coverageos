import pytest

@pytest.fixture(autouse=True)
def gate_secret(monkeypatch):
    monkeypatch.setenv("GATE_HMAC_SECRET", "unit-test-gate-secret")
