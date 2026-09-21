"""The household voice verification service: requests a call, completes it with a
transcript, and produces masked Evidence + an attribution record. No I/O other than
through the ports (Masker, EvidenceSink, AuditSink, RawStore, TaskStore, VoiceClient).
"""
from typing import Literal

from app.clock import now_iso
from app.contracts.common import Evidence, ExtractionMethod, SourceType
from app.contracts.decision import Candidate, Recommendation
from app.contracts.verification import VerificationTask
from app.ids import new_id
from app.verification.classify import classify_call
from app.verification.models import CallMeta, TranscriptLine
from app.verification.ports import AuditSink, EvidenceSink, Masker, RawStore, TaskStore
from app.verification.scripts import build_script
from app.verification.voice_client import VoiceClient

Purpose = Literal["household_confirmation", "pause_notice"]
Channel = Literal["gnani_outbound_call", "gnani_browser_session", "fake"]


class VerificationService:
    def __init__(
        self,
        *,
        masker: Masker,
        evidence: EvidenceSink,
        audit: AuditSink,
        raw: RawStore,
        tasks: TaskStore,
        voice: VoiceClient | None,
        callee_labels: dict[str, str] | None = None,
    ):
        self._masker = masker
        self._evidence = evidence
        self._audit = audit
        self._raw = raw
        self._tasks = tasks
        self._voice = voice
        # Keyed by verification_id, written in request() and read in complete(). Callers that
        # construct a fresh VerificationService per call (e.g. the router, one instance per
        # request) must pass the SAME dict across those instances, or a label set by request()
        # is invisible to a later complete() on a different instance and silently falls back
        # to the default.
        self._callee_labels: dict[str, str] = callee_labels if callee_labels is not None else {}

    def request(
        self,
        rec: Recommendation,
        cand: Candidate,
        *,
        purpose: Purpose,
        callee_member_token: str,
        language: str,
        relationship_labels: dict[str, str],
        product_display_name: str,
        simulated_counterparty: bool = True,
        channel: Channel = "fake",
        callee_label: str = "Father, policyholder",
    ) -> VerificationTask:
        script = build_script(
            rec, cand, lang=language, product_display_name=product_display_name,
            manager_label=relationship_labels["manager"], policyholder_label=relationship_labels["policyholder"],
        )
        task = VerificationTask(
            verification_id=new_id("ver"),
            household_id=rec.household_id,
            purpose=purpose,
            callee_member_token=callee_member_token,
            recommendation_id=rec.recommendation_id,
            candidate_id=cand.candidate_id,
            language=language,
            channel=channel,
            script=script,
            status="pending",
            simulated_counterparty=simulated_counterparty,
        )
        self._callee_labels[task.verification_id] = callee_label
        self._tasks.save(task)
        self._audit.append(
            rec.household_id, "verification.requested",
            f"Voice verification requested for {callee_member_token}",
            {"verification_id": task.verification_id, "channel": channel, "purpose": purpose},
        )
        return task

    def complete(
        self,
        verification_id: str,
        lines: list[TranscriptLine],
        turn_split_index: int | None,
        meta: CallMeta,
    ) -> VerificationTask:
        task = self._tasks.get(verification_id)
        if task is None:
            raise ValueError(f"unknown verification_id: {verification_id}")

        raw = {
            "lines": [ln.model_dump() for ln in lines],
            "turn_split_index": turn_split_index,
            "meta": meta.model_dump(),
        }
        raw_sha256 = self._raw.put(verification_id, raw)

        if turn_split_index is None:
            turn1_lines, turn2_lines = lines, None
        else:
            turn1_lines, turn2_lines = lines[:turn_split_index], lines[turn_split_index:]
        outcome, confidence = classify_call(turn1_lines, turn2_lines)

        masked_lines = [
            ln.model_copy(update={"text": self._masker.mask(ln.text)}) if ln.speaker == "callee" else ln
            for ln in lines
        ]
        callee_masked = [ln for ln in masked_lines if ln.speaker == "callee"]
        excerpt = "\n".join(f"[{ln.t_start_s}s] {ln.text}" for ln in callee_masked)

        ev = Evidence(
            id=new_id("ev"),
            source_type=SourceType.household_communication,
            method=ExtractionMethod.voice_transcript,
            excerpt=excerpt,
            confidence=confidence,
            captured_at=now_iso(),
        )
        self._evidence.add(ev)

        record = {
            "verification_id": verification_id,
            "channel": meta.channel,
            "session_id": meta.session_id,
            "started_at": meta.started_at,
            "language": meta.language,
            "callee_member_token": task.callee_member_token,
            "callee_label": self._callee_labels.get(verification_id, "Father, policyholder"),
            "script": task.script,
            "lines": [ln.model_dump() for ln in masked_lines],
            "raw_sha256": raw_sha256,
            "audio_sha256": meta.audio_sha256,
            "simulated_counterparty": task.simulated_counterparty,
            "outcome": outcome,
            "confidence": confidence,
            "evidence_id": ev.id,
        }

        completed_task = task.model_copy(update={
            "status": "completed",
            "outcome": outcome,
            "confidence": confidence,
            "evidence_id": ev.id,
            "transcript_ref": f"data/voice/{verification_id}.json",
        })
        self._tasks.save(completed_task, record)
        self._audit.append(
            task.household_id, "verification.completed",
            f"Voice verification completed: {outcome}",
            {"verification_id": verification_id, "outcome": outcome, "confidence": confidence, "channel": meta.channel},
        )
        return completed_task

    async def run_with_client(self, verification_id: str) -> VerificationTask:
        if self._voice is None:
            raise RuntimeError("VerificationService has no voice client configured")
        task = self._tasks.get(verification_id)
        if task is None:
            raise ValueError(f"unknown verification_id: {verification_id}")
        result = await self._voice.run(task.script, task.language)
        return self.complete(verification_id, result.lines, result.turn_split_index, result.meta)

    def confirm_in_person(
        self,
        rec: Recommendation,
        cand: Candidate,
        callee_member_token: str,
        confirmed_by_member_token: str,
    ) -> Evidence:
        ev = Evidence(
            id=new_id("ev"),
            source_type=SourceType.user_input,
            method=ExtractionMethod.human_entry,
            excerpt="Confirmed in person by the household manager",
            confidence=1.0,
            captured_at=now_iso(),
        )
        self._evidence.add(ev)
        self._audit.append(
            rec.household_id, "verification.completed",
            "Confirmed in person by the household manager",
            {
                "channel": "in_person",
                "recommendation_id": rec.recommendation_id,
                "candidate_id": cand.candidate_id,
                "callee_member_token": callee_member_token,
                "confirmed_by_member_token": confirmed_by_member_token,
                "evidence_id": ev.id,
            },
        )
        return ev
