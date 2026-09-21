import hashlib
import json

from pathlib import Path
import pytest

from app.contracts import builders
from app.contracts.common import ExtractionMethod, SourceType
from app.contracts.verification import VerificationTask
from app.verification.models import CallMeta
from app.verification.ports import InMemoryAuditSink, InMemoryEvidenceSink, InMemoryRawStore, InMemoryTaskStore, LocalRawStore, LocalTaskStore, MapMasker
from app.verification.service import VerificationService
from app.verification.voice_client import FakeVoiceClient

RELATIONSHIP_LABELS = {"manager": "आपकी बेटी", "policyholder": "आप"}


def _rec_cand():
    rec = builders.recommendation_a()
    cand = next(c for c in rec.candidates if c.candidate_id == rec.chosen_candidate_id)
    return rec, cand


def _service(*, masker=None, raw=None, tasks=None, voice=None):
    return VerificationService(
        masker=masker or MapMasker({}),
        evidence=InMemoryEvidenceSink(),
        audit=InMemoryAuditSink(),
        raw=raw or InMemoryRawStore(),
        tasks=tasks or InMemoryTaskStore(),
        voice=voice,
    )


async def _run_scenario(scenario: str, **service_kwargs):
    svc = VerificationService(
        masker=service_kwargs.pop("masker", None) or MapMasker({}),
        evidence=service_kwargs.pop("evidence", None) or InMemoryEvidenceSink(),
        audit=service_kwargs.pop("audit", None) or InMemoryAuditSink(),
        raw=service_kwargs.pop("raw", None) or InMemoryRawStore(),
        tasks=service_kwargs.pop("tasks", None) or InMemoryTaskStore(),
        voice=FakeVoiceClient(scenario),
    )
    rec, cand = _rec_cand()
    task = svc.request(
        rec, cand, purpose="household_confirmation", callee_member_token="MEMBER_01", language="hi-IN",
        relationship_labels=RELATIONSHIP_LABELS, product_display_name="Super Star",
    )
    completed = await svc.run_with_client(task.verification_id)
    return svc, completed


@pytest.mark.anyio
async def test_confirmed_creates_evidence_and_audit():
    audit = InMemoryAuditSink()
    svc, task = await _run_scenario("confirmed_hi", audit=audit)
    assert task.status == "completed"
    assert task.outcome == "confirmed"
    assert task.confidence == 0.9
    assert task.evidence_id is not None
    ev = svc._evidence.get(task.evidence_id)
    assert ev.source_type == SourceType.household_communication
    assert ev.method == ExtractionMethod.voice_transcript
    assert task.transcript_ref is not None
    types = [e["type"] for e in audit.events]
    assert types == ["verification.requested", "verification.completed"]


@pytest.mark.anyio
async def test_declined_outcome():
    _, task = await _run_scenario("declined_hi")
    assert task.outcome == "declined"
    assert task.confidence == 0.9


@pytest.mark.anyio
async def test_unclear_when_confirm_back_disagrees():
    _, task = await _run_scenario("unclear_hi")
    assert task.outcome == "unclear"
    assert task.confidence == 0.6


@pytest.mark.anyio
async def test_script_has_no_vault_values():
    # Real names/phone/policy numbers live only in fixtures/documents/*.source.json (the PII
    # scanner in tests/contracts/test_fixtures.py enforces this repo-wide); load them at test
    # time rather than hard-coding them here, so this file never carries the raw values itself.
    source_path = Path(__file__).resolve().parents[4] / "fixtures" / "documents" / "household_a.source.json"
    source = json.loads(source_path.read_text(encoding="utf-8"))
    real_values = [source["phone"], source["policy_number"]] + [m["name"] for m in source["members"]]

    rec, cand = _rec_cand()
    svc = _service()
    task = svc.request(
        rec, cand, purpose="household_confirmation", callee_member_token="MEMBER_01", language="hi-IN",
        relationship_labels=RELATIONSHIP_LABELS, product_display_name="Super Star",
    )
    for value in real_values:
        assert value not in task.script


@pytest.mark.anyio
async def test_devanagari_outcomes():
    _, confirmed = await _run_scenario("confirmed_devanagari")
    assert confirmed.outcome == "confirmed"
    _, declined = await _run_scenario("declined_devanagari")
    assert declined.outcome == "declined"


@pytest.mark.anyio
async def test_name_is_masked_before_storage():
    masker = MapMasker({"Meera": "MEMBER_03"})
    tasks = InMemoryTaskStore()
    svc, task = await _run_scenario("name_leak", masker=masker, tasks=tasks)
    ev = svc._evidence.get(task.evidence_id)
    assert "MEMBER_03" in ev.excerpt
    assert "Meera" not in ev.excerpt
    record = tasks.record(task.verification_id)
    assert "MEMBER_03" in json.dumps(record["lines"])
    assert "Meera" not in json.dumps(record["lines"])


@pytest.mark.anyio
async def test_name_leak_raw_store_keeps_the_unmasked_copy():
    masker = MapMasker({"Meera": "MEMBER_03"})
    raw = InMemoryRawStore()
    _, task = await _run_scenario("name_leak", masker=masker, raw=raw)
    raw_bytes = raw._raw[task.verification_id]
    assert b"Meera" in raw_bytes


@pytest.mark.anyio
async def test_no_answer():
    _, task = await _run_scenario("no_answer")
    assert task.outcome == "no_answer"
    assert task.confidence == 0.0
    assert task.evidence_id is not None


@pytest.mark.anyio
async def test_attribution_record_fields(tmp_path):
    tasks = LocalTaskStore(tmp_path)
    raw = LocalRawStore(tmp_path)
    svc, task = await _run_scenario("confirmed_hi", tasks=tasks, raw=raw)
    record = tasks.record(task.verification_id)
    for field in (
        "verification_id", "channel", "session_id", "started_at", "language", "callee_member_token",
        "callee_label", "script", "lines", "raw_sha256", "audio_sha256", "simulated_counterparty",
        "outcome", "confidence", "evidence_id",
    ):
        assert field in record, field
    assert record["simulated_counterparty"] is True
    raw_bytes = (tmp_path / "raw" / f"{task.verification_id}.json").read_bytes()
    assert record["raw_sha256"] == hashlib.sha256(raw_bytes).hexdigest()


def test_confirm_in_person_evidence():
    rec, cand = _rec_cand()
    audit = InMemoryAuditSink()
    svc = VerificationService(
        masker=MapMasker({}), evidence=InMemoryEvidenceSink(), audit=audit,
        raw=InMemoryRawStore(), tasks=InMemoryTaskStore(), voice=None,
    )
    ev = svc.confirm_in_person(rec, cand, "MEMBER_01", "MEMBER_03")
    assert ev.source_type == SourceType.user_input
    assert ev.method == ExtractionMethod.human_entry
    assert ev.confidence == 1.0
    assert any(e["type"] == "verification.completed" for e in audit.events)


@pytest.mark.anyio
async def test_task_validates_against_contract():
    _, task = await _run_scenario("confirmed_hi")
    round_tripped = VerificationTask.model_validate(task.model_dump())
    assert round_tripped == task


@pytest.fixture
def anyio_backend():
    return "asyncio"
