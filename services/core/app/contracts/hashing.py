import hashlib
import json
from typing import Any
from pydantic import BaseModel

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

def canonical_json(obj: BaseModel | dict | list) -> str:
    data = obj.model_dump(mode="json") if isinstance(obj, BaseModel) else obj
    return json.dumps(_normalise(data), sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)

def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()

def terms_hash(obj: BaseModel | dict | list) -> str:
    return "sha256:" + sha256_hex(canonical_json(obj))
