import json
from pathlib import Path
import jsonschema
from app.contracts.export import build_schema

ROOT = Path(__file__).resolve().parents[4]
FIX = ROOT / "fixtures"
SCAN_DIRS = [FIX, ROOT / "services", ROOT / "packages", ROOT / "apps"]
SKIP_PARTS = {"node_modules", ".next", ".venv", "documents", "__pycache__", "dist"}
TEXT_EXT = {".py", ".ts", ".tsx", ".json", ".md", ".yaml", ".yml", ".txt"}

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

def _raw_pii_values() -> set[str]:
    values: set[str] = set()
    for src in (FIX / "documents").glob("*.source.json"):
        d = json.loads(src.read_text())
        for key in ("policy_number", "customer_id", "phone", "email", "address", "pan", "aadhaar", "nominee", "intermediary_name"):
            if d.get(key) and d[key] not in {"Direct", "DIRECT"}:
                values.add(d[key])
        values.add(d["aadhaar"].replace(" ", ""))
        for m in d["members"]:
            values.add(m["name"])
    return values

def test_raw_pii_only_in_documents_folder():
    values = _raw_pii_values()
    offenders = []
    for base in SCAN_DIRS:
        if not base.exists():
            continue
        for f in base.rglob("*"):
            if not f.is_file() or f.suffix not in TEXT_EXT or SKIP_PARTS & set(f.relative_to(ROOT).parts):
                continue
            text = f.read_text(errors="ignore")
            offenders += [(str(f.relative_to(ROOT)), v) for v in values if v in text]
    assert offenders == []

def test_schedule_pdf_and_png_exist():
    assert (FIX / "documents" / "household_a_schedule.pdf").stat().st_size > 1000
    assert (FIX / "documents" / "household_a_schedule.png").stat().st_size > 1000
    assert (FIX / "documents" / "household_b_renewal_notice.pdf").stat().st_size > 1000
