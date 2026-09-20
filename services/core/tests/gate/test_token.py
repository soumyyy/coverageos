import base64
import json
import pytest
from app.gate import token_vectors
from app.gate.errors import GateTokenInvalid
from app.gate.token import issue_gate_token, verify_gate_token

EXPECTED_NAMES = ["valid", "valid_one_second_before_expiry", "expired_at_boundary", "expired_long_ago",
                  "tampered_amount", "tampered_terms_hash", "tampered_quote_ref", "tampered_exp_extended",
                  "wrong_secret", "malformed_no_dot", "malformed_three_parts", "malformed_empty",
                  "malformed_payload_not_json"]
S, NOW = "unit-test-secret", 1_800_000_000
ARGS = ("apr_T1", "sha256:" + "c" * 64, "qr_T1", 5_200_000)

def test_roundtrip_returns_payload():
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    assert verify_gate_token(tok, secret=S, now_s=NOW + 10) == {
        "approval_id": "apr_T1", "terms_hash": ARGS[1], "quote_ref": "qr_T1", "amount_paise": 5_200_000, "exp": NOW + 120}

def test_format_is_two_base64url_parts_without_padding():
    body, sig = issue_gate_token(*ARGS, secret=S, now_s=NOW).split(".")
    assert "=" not in body + sig and "+" not in body + sig and "/" not in body + sig

def test_tampered_amount_fails():  # S06 acceptance 6
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    forged = token_vectors._tamper(tok, amount_paise=1)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(forged, secret=S, now_s=NOW)
    assert e.value.reason == "bad_signature"

def test_expired_token_fails():  # S06 acceptance 6
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(tok, secret=S, now_s=NOW + 121)
    assert e.value.reason == "expired"

def test_secret_from_environment(monkeypatch):
    monkeypatch.setenv("GATE_HMAC_SECRET", "env-secret")
    tok = issue_gate_token(*ARGS, now_s=NOW)
    assert verify_gate_token(tok, now_s=NOW)["approval_id"] == "apr_T1"
    with pytest.raises(GateTokenInvalid):
        verify_gate_token(tok, secret="other", now_s=NOW)

def test_missing_secret_refuses_to_issue(monkeypatch):
    monkeypatch.delenv("GATE_HMAC_SECRET", raising=False)
    with pytest.raises(GateTokenInvalid):
        issue_gate_token(*ARGS, now_s=NOW)

def test_vectors_file_matches_and_every_case_verifies():
    on_disk = token_vectors.VECTORS_PATH.read_text()
    assert on_disk == token_vectors.render(), "run: cd services/core && uv run python -m app.gate.token_vectors"
    cases = json.loads(on_disk)
    assert [c["name"] for c in cases] == EXPECTED_NAMES
    assert {"valid", "tampered_amount", "tampered_terms_hash", "wrong_secret"} <= {c["name"] for c in cases}
    assert any(c["name"].startswith("expired") for c in cases) and any(c["name"].startswith("malformed") for c in cases)
    for c in cases:
        if c["expect"]["valid"]:
            assert verify_gate_token(c["token"], secret=c["verify_secret"], now_s=c["now_s"]) == c["expect"]["payload"], c["name"]
        else:
            with pytest.raises(GateTokenInvalid) as e:
                verify_gate_token(c["token"], secret=c["verify_secret"], now_s=c["now_s"])
            assert e.value.reason == c["expect"]["reason"], c["name"]

def _b64u(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def test_deeply_nested_payload_is_malformed():
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(_b64u(b"[" * 200000)[:2000] + ".AAAA", secret=S, now_s=1)
    assert e.value.reason == "malformed"
    # bypass the size cap to exercise the parser guard itself
    import app.gate.token as t
    old = t.MAX_TOKEN_CHARS
    t.MAX_TOKEN_CHARS = 10**7
    try:
        with pytest.raises(GateTokenInvalid) as e:
            verify_gate_token(_b64u(b"[" * 200000) + ".AAAA", secret=S, now_s=1)
        assert e.value.reason == "malformed"
    finally:
        t.MAX_TOKEN_CHARS = old

def test_oversized_token_is_malformed():
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(tok + "A" * 2048, secret=S, now_s=NOW)
    assert e.value.reason == "malformed"

def test_expired_and_tampered_reports_bad_signature():
    forged = token_vectors._tamper(issue_gate_token(*ARGS, secret=S, now_s=NOW), amount_paise=1)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(forged, secret=S, now_s=NOW + 10_000)
    assert e.value.reason == "bad_signature"

def test_verify_with_no_secret_reports_an_in_enum_reason(monkeypatch):
    tok = issue_gate_token(*ARGS, secret=S, now_s=NOW)
    monkeypatch.delenv("GATE_HMAC_SECRET", raising=False)
    with pytest.raises(GateTokenInvalid) as e:
        verify_gate_token(tok, now_s=NOW)
    assert e.value.reason in {"malformed", "bad_signature", "expired"}

def test_negative_amount_or_exp_is_malformed():
    negative_amount = issue_gate_token(ARGS[0], ARGS[1], ARGS[2], -1, secret=S, now_s=NOW)
    negative_exp = issue_gate_token(*ARGS, ttl_s=-10_000_000_000, secret=S, now_s=NOW)
    for tok in (negative_amount, negative_exp):
        with pytest.raises(GateTokenInvalid) as e:
            verify_gate_token(tok, secret=S, now_s=NOW)
        assert e.value.reason == "malformed"
