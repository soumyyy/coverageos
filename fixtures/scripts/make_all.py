import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from app.contracts import builders  # noqa: E402  (run from services/core via `make fixtures`)
from make_hash_vectors import main as make_hash_vectors  # noqa: E402
from make_schedule_pdf import render  # noqa: E402

FIX = HERE.parent

def _write(path: Path, model) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(model.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n")

def main() -> None:
    make_hash_vectors()
    for kind in ("legacy", "flagship", "other"):
        p = builders.product(kind)
        _write(FIX / "corpus_min" / f"{p.product_id}.json", p)
    for kind, si, rupees in (("legacy", 5, 36_500), ("legacy", 10, 48_000), ("flagship", 5, 39_000),
                             ("flagship", 10, 52_000), ("other", 5, 33_000), ("other", 10, 45_000)):
        q = builders.quote(kind, si, rupees)
        _write(FIX / "corpus_min" / "quotes" / f"{q.quote_id}.json", q)
    _write(FIX / "households" / "household_a.json", builders.household_a())
    _write(FIX / "households" / "household_a_policy_record.json", builders.policy_record_a())
    _write(FIX / "households" / "household_b.json", builders.household_b())
    _write(FIX / "households" / "household_b_policy_record.json", builders.policy_record_b())
    for name, make in builders.EXAMPLES.items():
        _write(FIX / "api" / f"{name}.json", make())
    docs = FIX / "documents"
    render(docs / "household_a.source.json", docs / "household_a_schedule.pdf", png=True)
    render(docs / "household_b.source.json", docs / "household_b_renewal_notice.pdf")

if __name__ == "__main__":
    main()
