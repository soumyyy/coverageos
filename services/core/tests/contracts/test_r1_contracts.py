"""R1 (2026-09-19) contract additions: household voice confirmation and per-candidate verdict reasons."""
import pytest
from pydantic import ValidationError

from app.contracts import builders
from app.contracts.common import SourceType
from app.contracts.verification import VerificationTask


def test_household_communication_source_type():
    assert SourceType.household_communication == "household_communication"


def test_candidate_carries_verdict_reasons_with_evidence():
    cand = builders.candidate_migrate_a()
    assert cand.verdict_reasons
    assert all(r.evidence_ids for r in cand.verdict_reasons)


def test_approval_links_policyholder_confirmation():
    assert builders.approval_a().policyholder_confirmation_evidence_id == "ev_VOICE_1"


def test_verification_task_is_household_confirmation():
    task = builders.verification_task()
    assert task.purpose == "household_confirmation"
    assert task.callee_member_token == "MEMBER_01"
    assert task.outcome == "confirmed"
    assert task.channel == "fake"


def test_verification_task_rejects_insurer_call_fields():
    data = builders.verification_task().model_dump()
    data["unknown_code"] = "BONUS_TRANSFER_TERMS"
    with pytest.raises(ValidationError):
        VerificationTask.model_validate(data)
