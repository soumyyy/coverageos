from typing import Literal
from app.contracts.common import Model

class VerificationTask(Model):
    verification_id: str
    household_id: str
    unknown_code: str
    question: str
    status: Literal["pending", "calling", "completed", "failed"]
    answer: str | None = None
    answer_structured: dict | None = None
    evidence_id: str | None = None
    transcript_ref: str | None = None
    simulated_counterparty: bool
