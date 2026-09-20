"""Gate token (interfaces sheet 4.3). Format:
    b64u(canonical_json(payload)) + "." + b64u(HMAC_SHA256(secret, b64u(canonical_json(payload))))
payload = {approval_id, terms_hash, quote_ref, amount_paise, exp}; exp is Unix seconds. The TS port lives in services/payments."""
import base64
import binascii
import hashlib
import hmac
import json
import os
from datetime import datetime
from app import clock
from app.contracts.hashing import canonical_json
from app.gate.errors import GateTokenInvalid

TTL_SECONDS = 120
MAX_TOKEN_CHARS = 2048
_FIELDS = {"approval_id": str, "terms_hash": str, "quote_ref": str, "amount_paise": int, "exp": int}

def _b64u(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

def _unb64u(text: str) -> bytes:
    if not text or any(ch not in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_" for ch in text):
        raise ValueError("not base64url")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))

def _secret(secret: str | None) -> bytes:
    value = secret if secret is not None else os.environ.get("GATE_HMAC_SECRET", "")
    if not value:
        raise GateTokenInvalid("GATE_HMAC_SECRET is not set")
    return value.encode("utf-8")

def _now_s() -> int:
    return int(datetime.fromisoformat(clock.now_iso().replace("Z", "+00:00")).timestamp())

def _sign(body: str, secret: bytes) -> str:
    return _b64u(hmac.new(secret, body.encode("ascii"), hashlib.sha256).digest())

def issue_gate_token(approval_id: str, terms_hash: str, quote_ref: str, amount_paise: int,
                     ttl_s: int = TTL_SECONDS, *, secret: str | None = None, now_s: int | None = None) -> str:
    payload = {"approval_id": approval_id, "terms_hash": terms_hash, "quote_ref": quote_ref,
               "amount_paise": amount_paise, "exp": (_now_s() if now_s is None else now_s) + ttl_s}
    body = _b64u(canonical_json(payload).encode("utf-8"))
    return f"{body}.{_sign(body, _secret(secret))}"

def verify_gate_token(token: str, *, secret: str | None = None, now_s: int | None = None) -> dict:
    """Return the payload, or raise GateTokenInvalid with reason malformed | bad_signature | expired."""
    parts = token.split(".") if isinstance(token, str) and len(token) <= MAX_TOKEN_CHARS else []
    if len(parts) != 2:
        raise GateTokenInvalid("malformed")
    body, sig = parts
    try:
        _unb64u(sig)
        payload = json.loads(_unb64u(body).decode("utf-8"))
    except (ValueError, UnicodeDecodeError, binascii.Error, RecursionError):
        raise GateTokenInvalid("malformed") from None
    if not isinstance(payload, dict) or set(payload) != set(_FIELDS) or any(
            type(payload[k]) is not t for k, t in _FIELDS.items()):
        raise GateTokenInvalid("malformed")
    if payload["amount_paise"] < 0 or payload["exp"] < 0:
        raise GateTokenInvalid("malformed")
    try:
        key = _secret(secret)
    except GateTokenInvalid:
        raise GateTokenInvalid("bad_signature") from None  # fail closed with an in-enum reason: nothing can be verified without a secret
    if not hmac.compare_digest(sig, _sign(body, key)):
        raise GateTokenInvalid("bad_signature")
    if (_now_s() if now_s is None else now_s) >= payload["exp"]:
        raise GateTokenInvalid("expired")
    return payload
