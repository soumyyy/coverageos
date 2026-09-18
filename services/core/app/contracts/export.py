import json
import sys
from pathlib import Path
from pydantic import BaseModel
from pydantic.json_schema import models_json_schema
from app.contracts.audit import AuditEvent, Job
from app.contracts.common import Evidence
from app.contracts.continuity import ContinuityReport
from app.contracts.corpus import NetworkHospital, ProductVersion, QuoteSnapshot
from app.contracts.decision import Candidate, Recommendation
from app.contracts.gate import ApprovalSnapshot, ComparableTerms, FinalTerms, GateRecord, Receipt, TermDiff
from app.contracts.memory import Household, PolicyRecord, PolicySchedule
from app.contracts.privacy import MaskedDocument, RedactionReport
from app.contracts.terms import PolicyTerms
from app.contracts.verification import VerificationTask

TOP_LEVEL_MODELS: list[type[BaseModel]] = [
    Evidence, PolicyTerms, ProductVersion, QuoteSnapshot, NetworkHospital, MaskedDocument, RedactionReport,
    PolicySchedule, Household, PolicyRecord, ContinuityReport, Candidate, Recommendation, ComparableTerms,
    ApprovalSnapshot, FinalTerms, TermDiff, GateRecord, Receipt, AuditEvent, Job, VerificationTask,
]

def build_schema() -> dict:
    _, top = models_json_schema(
        [(m, "serialization") for m in TOP_LEVEL_MODELS], ref_template="#/definitions/{model}"
    )
    return {
        "$schema": "http://json-schema.org/draft-07/schema#",
        "title": "CoverageOSContracts",
        "type": "object",
        "properties": {m.__name__: {"$ref": f"#/definitions/{m.__name__}"} for m in TOP_LEVEL_MODELS},
        "definitions": top["$defs"],
    }

def main(out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "all.json").write_text(json.dumps(build_schema(), indent=2, sort_keys=True, ensure_ascii=False) + "\n")

if __name__ == "__main__":
    main(sys.argv[1])
