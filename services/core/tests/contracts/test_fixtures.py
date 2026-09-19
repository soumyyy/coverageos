import json
from pathlib import Path
import jsonschema
from app.contracts.export import build_schema

ROOT = Path(__file__).resolve().parents[4]
FIX = ROOT / "fixtures"
SKIP_PARTS = {"node_modules", ".next", ".venv", "__pycache__", "dist"}

def _schema_ref(name: str) -> dict:
    return {"$ref": f"#/definitions/{name}", "definitions": build_schema()["definitions"]}

def test_api_examples_validate():
    files = sorted((FIX / "api").glob("*.json"))
    assert len(files) >= 20
    for f in files:
        jsonschema.validate(json.loads(f.read_text()), _schema_ref(f.stem))

def test_corpus_min_and_households_validate():
    for f in (FIX / "corpus_min").glob("*.json"):
        jsonschema.validate(json.loads(f.read_text()), _schema_ref("ProductVersion"))
    for f in (FIX / "corpus_min" / "quotes").glob("*.json"):
        jsonschema.validate(json.loads(f.read_text()), _schema_ref("QuoteSnapshot"))
    for h in ("a", "b"):
        jsonschema.validate(json.loads((FIX / "households" / f"household_{h}.json").read_text()), _schema_ref("Household"))
        jsonschema.validate(json.loads((FIX / "households" / f"household_{h}_policy_record.json").read_text()), _schema_ref("PolicyRecord"))

def _norm(s: str) -> str:
    """Lower-case and drop everything but letters/digits (whitespace/punctuation-insensitive)."""
    return "".join(ch for ch in s.lower() if ch.isalnum())

def _raw_pii_values(root: Path) -> set[str]:
    """Normalised needles: literal values, name parts (first+last), and DOBs (dd/mm/yyyy and ISO)."""
    needles: set[str] = set()
    for src in (root / "fixtures" / "documents").glob("*.source.json"):
        d = json.loads(src.read_text())
        raw: list[str] = []
        for key in ("policy_number", "customer_id", "phone", "email", "address", "pan", "aadhaar", "nominee", "intermediary_name"):
            if d.get(key) and d[key] not in {"Direct", "DIRECT"}:
                raw.append(d[key])
        names = [m["name"] for m in d["members"]] + [n for n in (d.get("nominee"), d.get("intermediary_name")) if n and n.lower() != "direct"]
        raw += names
        for n in names:
            parts = n.split()
            if len(parts) >= 2:
                raw += [parts[0] + parts[-1], parts[-1] + parts[0]]
        for m in d["members"]:
            dob = m.get("dob")
            if dob:
                raw.append(dob)
                dd, mm, yyyy = dob.split("/")
                raw.append(f"{yyyy}-{mm}-{dd}")
        needles |= {_norm(v) for v in raw if _norm(v)}
    return needles

def _is_allowlisted(f: Path, root: Path) -> bool:
    """Only *.source.json, generated PDFs and PNGs directly under fixtures/documents may hold raw PII."""
    return f.parent == root / "fixtures" / "documents" and (f.name.endswith(".source.json") or f.suffix in {".pdf", ".png"})

def scan_for_pii(root: Path) -> list[tuple[str, str]]:
    needles = _raw_pii_values(root)
    offenders = []
    for base in (root / "fixtures", root / "services", root / "packages", root / "apps"):
        if not base.exists():
            continue
        for f in base.rglob("*"):
            if not f.is_file() or SKIP_PARTS & set(f.relative_to(root).parts) or _is_allowlisted(f, root):
                continue
            text = _norm(f.read_bytes().decode("utf-8", errors="ignore"))
            offenders += [(str(f.relative_to(root)), "<pii-needle>") for n in needles if n in text]
    return offenders

def test_raw_pii_only_in_documents_folder():
    assert scan_for_pii(ROOT) == []

# Synthetic person used only by the guard self-tests (never matches committed fixtures).
_SYNTH = {
    "policy_number": "ZP/000/99", "customer_id": "CUSTZ0001", "phone": "7001234567",
    "email": "zed.test@example.org", "address": "9 Nowhere Lane", "pan": "ZZZZZ9999Z",
    "aadhaar": "1111 2222 3333", "nominee": "Yara Quill", "intermediary_name": "Direct",
    "members": [{"name": "Zed Quentin Harlow", "dob": "05/07/1970"}],
}

def _tree(tmp_path: Path, leak_rel: str | None = None, leak_text: str = "") -> Path:
    docs = tmp_path / "fixtures" / "documents"
    docs.mkdir(parents=True)
    (docs / "z.source.json").write_text(json.dumps(_SYNTH))
    (docs / "z_schedule.pdf").write_bytes(b"Zed Quentin Harlow 7001234567")
    (docs / "z_schedule.png").write_bytes(b"Zed Quentin Harlow")
    (tmp_path / "services").mkdir()
    if leak_rel:
        f = tmp_path / leak_rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(leak_text)
    return tmp_path

def test_guard_clean_tree_passes(tmp_path):
    assert scan_for_pii(_tree(tmp_path)) == []

def test_guard_catches_plain_leak(tmp_path):
    assert scan_for_pii(_tree(tmp_path, "fixtures/api/x.json", '{"n": "Zed Quentin Harlow"}'))

def test_guard_catches_leak_in_unrelated_documents_dir(tmp_path):
    assert scan_for_pii(_tree(tmp_path, "services/core/app/documents/seed.py", 'N = "Zed Quentin Harlow"'))

def test_guard_catches_non_source_file_in_fixtures_documents(tmp_path):
    assert scan_for_pii(_tree(tmp_path, "fixtures/documents/z.masked.json", '{"n": "Zed Quentin Harlow"}'))

def test_guard_catches_nested_source_named_file_outside_allowlist(tmp_path):
    assert scan_for_pii(_tree(tmp_path, "fixtures/documents/sub/z.source.json", '{"n": "Zed Quentin Harlow"}'))

def test_guard_catches_phone_variants(tmp_path):
    for i, v in enumerate(("70012 34567", "+91-70012-34567", "700 123 4567")):
        assert scan_for_pii(_tree(tmp_path / str(i), "packages/x/y.ts", f'const p = "{v}";')), v

def test_guard_catches_name_part_pairs_case_insensitive(tmp_path):
    for i, v in enumerate(("Zed Harlow", "ZED  HARLOW", "harlow, zed")):
        assert scan_for_pii(_tree(tmp_path / str(i), "packages/x/y.ts", f'// {v}')), v

def test_guard_catches_dob_values(tmp_path):
    for i, v in enumerate(("05/07/1970", "1970-07-05")):
        assert scan_for_pii(_tree(tmp_path / str(i), "fixtures/api/d.json", f'{{"dob": "{v}"}}')), v

def test_guard_ignores_skipped_dirs(tmp_path):
    assert scan_for_pii(_tree(tmp_path, "packages/x/node_modules/y.js", "Zed Quentin Harlow")) == []

def test_schedule_pdf_and_png_exist():
    assert (FIX / "documents" / "household_a_schedule.pdf").stat().st_size > 1000
    assert (FIX / "documents" / "household_a_schedule.png").stat().st_size > 1000
    assert (FIX / "documents" / "household_b_renewal_notice.pdf").stat().st_size > 1000
