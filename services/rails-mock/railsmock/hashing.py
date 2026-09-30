"""Canonical JSON and terms fingerprint. Copied from services/core/app/contracts/hashing.py so this service
deploys on its own; tests/test_hashing.py checks it against the shared fixtures/hash_vectors.json."""
import hashlib
import json
from typing import Any


def _normalise(v: Any) -> Any:
    if isinstance(v, dict):
        return {k: _normalise(x) for k, x in v.items() if x is not None}
    if isinstance(v, list):
        return [_normalise(x) for x in v]
    if isinstance(v, bool) or v is None or isinstance(v, (int, str)):
        return v
    if isinstance(v, float):
        if v != v or v in (float("inf"), float("-inf")):
            raise ValueError("non-finite float in canonical JSON")
        if v.is_integer():
            return int(v)
        if abs(v) < 1e-4 or abs(v) >= 1e16:
            raise ValueError(f"float {v!r} not representable identically in Python and JS")
        return v
    raise TypeError(f"unsupported type in canonical JSON: {type(v).__name__}")


def canonical_json(obj: dict | list) -> str:
    return json.dumps(_normalise(obj), sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def terms_hash(obj: dict | list) -> str:
    return "sha256:" + hashlib.sha256(canonical_json(obj).encode("utf-8")).hexdigest()
