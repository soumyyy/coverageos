from enum import StrEnum
from typing import Annotated, Generic, TypeVar
from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")
Paise = Annotated[int, Field(ge=0)]
ISODate = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]

def lakh(n: float) -> int:
    """Rupees in lakh -> paise. 1 lakh = ₹1,00,000 = 10,000,000 paise."""
    return int(round(n * 10_000_000))

class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")

class SourceType(StrEnum):
    user_document = "user_document"
    official_policy_wording = "official_policy_wording"
    official_cis = "official_cis"
    official_prospectus = "official_prospectus"
    official_brochure = "official_brochure"
    regulatory_rule = "regulatory_rule"
    external_quote = "external_quote"
    insurer_communication = "insurer_communication"
    user_input = "user_input"
    agent_inference = "agent_inference"
    simulated_insurer = "simulated_insurer"
    household_communication = "household_communication"

class ExtractionMethod(StrEnum):
    deterministic_parser = "deterministic_parser"
    llm_extraction = "llm_extraction"
    human_entry = "human_entry"
    voice_transcript = "voice_transcript"
    rule_engine = "rule_engine"
    ocr_llm = "ocr_llm"

class Evidence(Model):
    id: str
    source_type: SourceType
    document_id: str | None = None
    page: int | None = None
    clause: str | None = None
    excerpt: str | None = None
    excerpt_verified: bool = False
    rule_id: str | None = None
    citation: str | None = None
    method: ExtractionMethod
    confidence: float = Field(ge=0.0, le=1.0)
    captured_at: str

class FactStatus(StrEnum):
    known = "known"
    unknown = "unknown"
    not_applicable = "not_applicable"

class Fact(Model, Generic[T]):
    value: T | None = None
    status: FactStatus
    evidence_ids: list[str] = []
    verified_by_human: bool = False
