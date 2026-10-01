import json
from pathlib import Path

from railsmock.hashing import canonical_json, terms_hash

VECTORS = Path(__file__).resolve().parents[3] / "fixtures" / "hash_vectors.json"


def test_matches_shared_hash_vectors():
    for v in json.loads(VECTORS.read_text()):
        assert canonical_json(v["input"]) == v["canonical"], v["name"]
        assert terms_hash(v["input"]) == v["hash"], v["name"]
