from enum import StrEnum
from app.contracts.common import Model

class Actor(StrEnum):
    user = "user"
    agent = "agent"
    system = "system"
    insurer_sim = "insurer_sim"
    pine = "pine"
    gnani = "gnani"

AUDIT_EVENT_TYPES: tuple[str, ...] = (
    "document.uploaded", "privacy.masked", "privacy.residual_scan_failed", "extraction.schedule_extracted",
    "extraction.fields_flagged", "corpus.product_matched", "memory.policy_created", "memory.fields_confirmed",
    "continuity.evaluated", "decision.candidates_screened", "decision.recommended", "explanation.generated",
    "verification.requested", "verification.completed", "approval.created", "consent.granted", "mandate.active",
    "gate.recheck_started", "gate.matched", "gate.paused", "approval.superseded", "payment.initiated",
    "payment.succeeded", "payment.failed", "memory.updated", "gate.cancelled",
)

class AuditEvent(Model):
    seq: int
    audit_id: str
    household_id: str
    at: str
    actor: Actor
    type: str
    summary: str
    data: dict
    prev_hash: str
    hash: str

class JobStatus(StrEnum):
    queued = "queued"
    running = "running"
    succeeded = "succeeded"
    failed = "failed"

class Job(Model):
    job_id: str
    kind: str
    status: JobStatus
    result_ref: str | None = None
    error: dict | None = None
