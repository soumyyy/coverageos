import json
from pathlib import Path
import pytest
from app.contracts import builders
from app.contracts.hashing import canonical_json, terms_hash

VECTORS = Path(__file__).resolve().parents[4] / "fixtures" / "hash_vectors.json"

def test_sorted_keys_no_whitespace_nulls_dropped():
    assert canonical_json({"b": 1, "a": None, "c": {"z": 2, "y": [3, None]}}) == '{"b":1,"c":{"y":[3,null],"z":2}}'

def test_integral_float_renders_as_int():
    assert canonical_json({"p": 20.0, "q": 12.5}) == '{"p":20,"q":12.5}'

def test_unicode_not_escaped():
    assert canonical_json({"t": "₹5,00,000"}) == '{"t":"₹5,00,000"}'

def test_rejects_tiny_float():
    with pytest.raises(ValueError):
        canonical_json({"x": 0.00001})

def test_terms_hash_prefix_and_stability():
    t = builders.comparable_terms_flagship_10l()
    h = terms_hash(t)
    assert h.startswith("sha256:") and len(h) == 71
    assert terms_hash(type(t).model_validate_json(t.model_dump_json())) == h

def test_vectors_file_matches():
    for v in json.loads(VECTORS.read_text()):
        assert canonical_json(v["input"]) == v["canonical"], v["name"]
        assert terms_hash(v["input"]) == v["hash"], v["name"]
