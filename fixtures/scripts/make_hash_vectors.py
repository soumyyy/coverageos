import json
from pathlib import Path
from app.contracts import builders
from app.contracts.hashing import canonical_json, terms_hash

ROOT = Path(__file__).resolve().parents[2]

def build() -> list[dict]:
    cases = [
        ("key_order", {"b": 2, "a": 1}),
        ("nested_nulls", {"x": None, "y": {"b": [1, None, {"k": None, "j": True}], "a": "s"}}),
        ("floats", {"pct": 20.0, "half": 12.5, "q": 0.1}),
        ("unicode_and_escapes", {"s": "₹5,00,000 \"quoted\"\nline\ttab"}),
        ("list_order_kept", {"l": ["MEMBER_02", "MEMBER_01"]}),
        ("comparable_terms", builders.comparable_terms_flagship_10l().model_dump(mode="json")),
    ]
    return [{"name": n, "input": i, "canonical": canonical_json(i), "hash": terms_hash(i)} for n, i in cases]

def main() -> None:
    (ROOT / "fixtures" / "hash_vectors.json").write_text(json.dumps(build(), indent=2, ensure_ascii=False) + "\n")

if __name__ == "__main__":
    main()
