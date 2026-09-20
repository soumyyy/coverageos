"""Emit fixtures/gate_token_vectors.json. Run: cd services/core && uv run python -m app.gate.token_vectors
Each case: verify `token` with `verify_secret` at `now_s`; `expect` is {valid:true, payload} or {valid:false, reason}.
Reasons: malformed | bad_signature | expired. Check order: malformed, signature, expiry (expired when now_s >= exp).
The secrets below are test data, not credentials."""
import base64
import json
from pathlib import Path
from app.contracts.hashing import canonical_json
from app.gate.token import issue_gate_token

VECTORS_PATH = Path(__file__).resolve().parents[4] / "fixtures" / "gate_token_vectors.json"
SECRET = "gate-vector-secret-not-for-production"
OTHER_SECRET = "a-different-secret-not-for-production"
NOW_S = 1_790_000_000
BASE = dict(approval_id="apr_VECTOR_1", terms_hash="sha256:" + "a" * 64, quote_ref="qr_VECTOR_1", amount_paise=5_200_000)

def _tamper(token: str, **changes) -> str:
    """Swap in a different payload but keep the original signature."""
    body, sig = token.split(".")
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    payload.update(changes)
    forged = base64.urlsafe_b64encode(canonical_json(payload).encode()).rstrip(b"=").decode()
    return f"{forged}.{sig}"

def _case(name: str, token: str, expect: dict, *, verify_secret: str = SECRET, now_s: int = NOW_S) -> dict:
    return {"name": name, "token": token, "verify_secret": verify_secret, "now_s": now_s, "expect": expect}

def build_vectors() -> list[dict]:
    good = issue_gate_token(**BASE, secret=SECRET, now_s=NOW_S)
    payload = {**BASE, "exp": NOW_S + 120}
    ok = {"valid": True, "payload": payload}
    bad = lambda reason: {"valid": False, "reason": reason}
    return [
        _case("valid", good, ok),
        _case("valid_one_second_before_expiry", good, ok, now_s=NOW_S + 119),
        _case("expired_at_boundary", good, bad("expired"), now_s=NOW_S + 120),
        _case("expired_long_ago", issue_gate_token(**BASE, secret=SECRET, now_s=NOW_S - 1000), bad("expired")),
        _case("tampered_amount", _tamper(good, amount_paise=100), bad("bad_signature")),
        _case("tampered_terms_hash", _tamper(good, terms_hash="sha256:" + "b" * 64), bad("bad_signature")),
        _case("tampered_quote_ref", _tamper(good, quote_ref="qr_OTHER"), bad("bad_signature")),
        _case("tampered_exp_extended", _tamper(good, exp=NOW_S + 999_999), bad("bad_signature")),
        _case("wrong_secret", good, bad("bad_signature"), verify_secret=OTHER_SECRET),
        _case("malformed_no_dot", good.replace(".", ""), bad("malformed")),
        _case("malformed_three_parts", good + ".x", bad("malformed")),
        _case("malformed_empty", "", bad("malformed")),
        _case("malformed_payload_not_json", "bm90LWpzb24." + good.split(".")[1], bad("malformed")),
    ]

def render() -> str:
    return json.dumps(build_vectors(), indent=2, ensure_ascii=False) + "\n"

def main() -> None:
    VECTORS_PATH.write_text(render())
    print(f"wrote {VECTORS_PATH}")

if __name__ == "__main__":
    main()
