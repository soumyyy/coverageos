from app.contracts import builders
from app.contracts.common import SourceType
from app.gate.clients import QuoteRequest
from app.gate.fakes import make_fakes
from app.gate.fixture_registry import FixtureRegistry
from app.gate.machine import GateService
from app.gate.snapshot import create_approval

NOW = "2026-09-25T10:00:00.000000Z"
LATER = "2026-09-25T10:05:00.000000Z"
ACK = ["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"]

def hero_approval(now: str = NOW):
    ev = builders.evidence("ev_VOICE_1", SourceType.household_communication).model_copy(update={"confidence": 0.9})
    return create_approval(builders.recommendation_a(), "cand_FIXTURE_MIG", "MEMBER_03", ACK, now, "MEMBER_01", ev,
                           builders.policy_record_a(), FixtureRegistry(), verification=builders.verification_task())

class Rig:
    """A GateService wired to the in-process fakes. `sleeps` records every requested sleep instead of waiting."""
    def __init__(self, scenario: str = "match", mode: str = "mock", *, on_paid=None, **payments_kw):
        self.pay, self.sim = make_fakes(mode, scenario, **payments_kw)
        self.sleeps: list[float] = []
        self.svc = GateService(self.pay.client(), self.sim.client(), now=lambda: LATER, sleep=self.sleeps.append, on_paid=on_paid)
        self.approval = hero_approval()

    def ready(self):
        self.svc.start(self.approval, QuoteRequest.for_approval(self.approval, "persona_a"))
        self.svc.await_consent(self.approval.approval_id)
        return self.svc.await_mandate(self.approval.approval_id)
