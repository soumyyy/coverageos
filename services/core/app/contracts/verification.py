from typing import Literal
from pydantic import Field
from app.contracts.common import Model

class VerificationTask(Model):
    """A household voice confirmation (S11 after R1), not an insurer call."""
    verification_id: str
    household_id: str
    purpose: Literal["household_confirmation", "pause_notice"]
    callee_member_token: str
    recommendation_id: str | None = None
    candidate_id: str | None = None
    approval_id: str | None = None
    language: Literal["hi-IN", "en-IN"]
    channel: Literal["gnani_outbound_call", "gnani_browser_session", "fake"]
    script: str
    status: Literal["pending", "calling", "completed", "failed"]
    outcome: Literal["confirmed", "declined", "unclear", "no_answer"] | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    evidence_id: str | None = None
    transcript_ref: str | None = None
    simulated_counterparty: bool
