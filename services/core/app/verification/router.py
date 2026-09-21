"""REST routes, the browser WebSocket bridge and the in-person fallback (spec §2, §4).

Owns its own error envelope and (dev-only) CORS handling so nothing beyond the single
`app.include_router(verification_router)` line in main.py is required.
"""
import asyncio
import json
import os
import time
from typing import Literal

from fastapi import APIRouter, Depends, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.contracts import builders
from app.contracts.decision import Candidate, Recommendation
from app.contracts.memory import Household, Relationship
from app.verification.gnani import GnaniSTTStream, GnaniTTS, VoiceProviderError, VoiceRateLimited
from app.verification.models import TranscriptLine
from app.verification.ports import InMemoryAuditSink, InMemoryEvidenceSink, LocalRawStore, LocalTaskStore, MapMasker
from app.verification.service import VerificationService
from app.verification.session import ScriptedSession
from app.verification.voice_client import FakeVoiceClient

router = APIRouter()

# ---------------------------------------------------------------------------
# Error envelope
# ---------------------------------------------------------------------------


def _error(code: str, message: str, *, status: int, details: dict | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message, "details": details or {}}})


VERIFICATION_NOT_FOUND = "VERIFICATION_NOT_FOUND"

# ---------------------------------------------------------------------------
# Context: recommendation/household resolution. S08 (the routes/lookup section) does
# not exist yet, so this always resolves to household A / builders.recommendation_a().
# Not one of ruling 6's three named ports (Masker/EvidenceSink/AuditSink) — this is
# the same "stub behind a swappable seam" approach applied to the S08 gap specifically,
# so S08 can later replace get_verification_context() with a real lookup in one place.
# ---------------------------------------------------------------------------


class VerificationContext:
    def get_recommendation(self, recommendation_id: str) -> Recommendation:
        return builders.recommendation_a()

    def get_household(self, household_id: str) -> Household:
        return builders.household_a()


def get_verification_context() -> VerificationContext:
    return VerificationContext()


# HouseholdMember has no gender field yet, so this maps the callee's own relationship_to_manager
# to how *they* would refer to the manager. Correct for household A (father calling in, daughter
# manages); a generic fallback covers anything else until S08/S01 provide real relationship data.
_MANAGER_LABEL = {
    "hi-IN": {Relationship.father: "आपकी बेटी", Relationship.mother: "आपकी बेटी", Relationship.self_: "आप"},
    "en-IN": {Relationship.father: "your daughter", Relationship.mother: "your daughter", Relationship.self_: "you"},
}
_DEFAULT_MANAGER_LABEL = {"hi-IN": "आपके परिवार के सदस्य ने", "en-IN": "your family member"}
_POLICYHOLDER_LABEL = {"hi-IN": "आप", "en-IN": "you"}


def _relationship_labels(household: Household, callee_member_token: str, language: str) -> dict[str, str]:
    member = next((m for m in household.members if m.member_token == callee_member_token), None)
    manager_table = _MANAGER_LABEL[language]
    manager_label = manager_table.get(member.relationship_to_manager, _DEFAULT_MANAGER_LABEL[language]) if member else _DEFAULT_MANAGER_LABEL[language]
    return {"manager": manager_label, "policyholder": _POLICYHOLDER_LABEL[language]}


def _product_display_name(product_id: str) -> str:
    for kind in ("legacy", "flagship", "other"):
        p = builders.product(kind)
        if p.product_id == product_id:
            return p.product_name
    return product_id


def _resolve_candidate(rec: Recommendation, candidate_id: str) -> Candidate:
    return next((c for c in rec.candidates if c.candidate_id == candidate_id), None) or next(
        c for c in rec.candidates if c.candidate_id == rec.chosen_candidate_id
    )


# ---------------------------------------------------------------------------
# Shared stores (module lifetime) and the service factory
# ---------------------------------------------------------------------------

_masker = MapMasker({})  # TODO(S01): swap for privacy.mask once it lands
_evidence_sink = InMemoryEvidenceSink()
_audit_sink = InMemoryAuditSink()
_task_store = LocalTaskStore()
_raw_store = LocalRawStore()
# _service_for_channel builds a fresh VerificationService per call (request() and the later
# complete() can land on different instances, e.g. POST /api/verifications vs. the WS handler),
# so callee_labels must be a module-level dict shared across all of them, not per-instance state.
_callee_labels: dict[str, str] = {}


def _service_for_channel(channel: str) -> VerificationService:
    voice = FakeVoiceClient(os.environ.get("VOICE_FAKE_SCENARIO", "confirmed_hi")) if channel == "fake" else None
    return VerificationService(
        masker=_masker, evidence=_evidence_sink, audit=_audit_sink, raw=_raw_store, tasks=_task_store, voice=voice,
        callee_labels=_callee_labels,
    )


# ---------------------------------------------------------------------------
# Dev-only CORS (VOICE_DEV_CORS=1), scoped to this router only per the plan.
# ---------------------------------------------------------------------------

_LOCAL_ORIGIN_PREFIXES = ("http://localhost", "http://127.0.0.1")


def _apply_dev_cors(request: Request, response: Response) -> None:
    if os.environ.get("VOICE_DEV_CORS") != "1":
        return
    origin = request.headers.get("origin", "")
    if origin.startswith(_LOCAL_ORIGIN_PREFIXES):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"


@router.options("/api/verifications")
@router.options("/api/verifications/{verification_id}")
@router.options("/api/verifications/{verification_id}/in-person")
async def _voice_cors_preflight(request: Request, verification_id: str | None = None) -> Response:
    response = Response(status_code=204)
    _apply_dev_cors(request, response)
    if os.environ.get("VOICE_DEV_CORS") == "1":
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return response


# ---------------------------------------------------------------------------
# REST
# ---------------------------------------------------------------------------


class VerificationRequestBody(BaseModel):
    household_id: str
    recommendation_id: str
    candidate_id: str
    purpose: Literal["household_confirmation", "pause_notice"] = "household_confirmation"
    callee_member_token: str
    language: Literal["hi-IN", "en-IN"]


@router.post("/api/verifications")
async def create_verification(
    body: VerificationRequestBody,
    request: Request,
    response: Response,
    ctx: VerificationContext = Depends(get_verification_context),
):
    _apply_dev_cors(request, response)
    rec = ctx.get_recommendation(body.recommendation_id)
    cand = _resolve_candidate(rec, body.candidate_id)
    household = ctx.get_household(body.household_id)
    channel = os.environ.get("VOICE_CHANNEL", "fake")

    service = _service_for_channel(channel)
    task = service.request(
        rec, cand,
        purpose=body.purpose,
        callee_member_token=body.callee_member_token,
        language=body.language,
        relationship_labels=_relationship_labels(household, body.callee_member_token, body.language),
        product_display_name=_product_display_name(cand.product_id),
        channel=channel,
    )

    if channel == "fake":
        task = await service.run_with_client(task.verification_id)
    return task.model_dump()


@router.get("/api/verifications/{verification_id}")
async def get_verification(verification_id: str, request: Request, response: Response):
    _apply_dev_cors(request, response)
    task = _task_store.get(verification_id)
    if task is None:
        return _error(VERIFICATION_NOT_FOUND, f"no verification with id {verification_id}", status=404)
    record = _task_store.record(verification_id)
    return {"task": task.model_dump(), "record": record}


class InPersonBody(BaseModel):
    confirmed_by_member_token: str


@router.post("/api/verifications/{verification_id}/in-person")
async def confirm_in_person(
    verification_id: str,
    body: InPersonBody,
    request: Request,
    response: Response,
    ctx: VerificationContext = Depends(get_verification_context),
):
    _apply_dev_cors(request, response)
    task = _task_store.get(verification_id)
    if task is None:
        return _error(VERIFICATION_NOT_FOUND, f"no verification with id {verification_id}", status=404)
    rec = ctx.get_recommendation(task.recommendation_id or "")
    cand = _resolve_candidate(rec, task.candidate_id or rec.chosen_candidate_id)
    service = _service_for_channel("fake")
    ev = service.confirm_in_person(rec, cand, task.callee_member_token, body.confirmed_by_member_token)
    return ev.model_dump()


# ---------------------------------------------------------------------------
# WebSocket bridge: GET /ws/verifications/{id}/session (spec §4, task S11.7 table)
# ---------------------------------------------------------------------------

# Overridable factories so tests can inject fakes without touching the network.
def _default_tts_factory(api_key: str) -> GnaniTTS:
    return GnaniTTS(api_key, voice=os.environ.get("VOICE_TTS_VOICE", "Chitra"))


def _default_stt_factory(api_key: str, lang: str) -> GnaniSTTStream:
    return GnaniSTTStream(api_key, lang)


tts_factory = _default_tts_factory
stt_factory = _default_stt_factory


class _Turn:
    def __init__(self):
        self.value = 0


class _WSBridge:
    """Pumps websocket.receive() once, so exactly one coroutine ever reads the socket.
    Binary frames are only routed to the mic queue while `listening` is True (echo guard,
    spec §4): frames arriving before the server has sent `listening` for the current turn
    are dropped, never queued for later. Text/JSON frames go to a separate control queue.
    """

    def __init__(self, ws: WebSocket):
        self._ws = ws
        self._mic: asyncio.Queue[bytes | None] = asyncio.Queue()
        self._control: asyncio.Queue[dict] = asyncio.Queue()
        self.listening = False
        self.closed = False
        self._pump_task: asyncio.Task | None = None

    async def _mark_closed(self) -> None:
        """Wake every waiter: the control queue and the mic queue both learn the client is gone."""
        self.closed = True
        await self._control.put({"type": "__disconnect__"})
        await self._mic.put(None)  # sentinel: a listener blocked on mic audio must not wait out its timeout

    def start(self) -> None:
        self._pump_task = asyncio.create_task(self._pump())

    async def stop(self) -> None:
        if self._pump_task is not None:
            self._pump_task.cancel()
            try:
                await self._pump_task
            except (asyncio.CancelledError, Exception):
                pass

    async def _pump(self) -> None:
        try:
            while True:
                message = await self._ws.receive()
                if message.get("type") == "websocket.disconnect":
                    await self._mark_closed()
                    return
                data = message.get("bytes")
                if data is not None:
                    if self.listening:
                        await self._mic.put(data)
                    continue  # echo guard: drop mic frames sent before `listening`
                text = message.get("text")
                if text is not None:
                    try:
                        control = json.loads(text)
                    except ValueError:
                        continue  # a malformed client message must not kill the pump and hang the session
                    if isinstance(control, dict):
                        await self._control.put(control)
        except asyncio.CancelledError:
            return
        except (WebSocketDisconnect, RuntimeError):
            await self._mark_closed()  # RuntimeError: receive() after the socket already closed

    async def send_json(self, data: dict) -> None:
        await self._ws.send_json(data)

    async def send_bytes(self, data: bytes) -> None:
        await self._ws.send_bytes(data)

    async def wait_for_control(self, type_: str, timeout_s: float, *, turn: int | None = None) -> dict | None:
        if self.closed:
            raise WebSocketDisconnect()
        end = time.monotonic() + timeout_s
        while True:
            remaining = max(0.0, end - time.monotonic())
            try:
                msg = await asyncio.wait_for(self._control.get(), timeout=remaining)
            except asyncio.TimeoutError:
                return None
            if msg.get("type") == "__disconnect__":
                raise WebSocketDisconnect()
            if msg.get("type") == type_ and (turn is None or msg.get("turn") == turn):
                return msg
            # a stale/mismatched control message (e.g. a late "played" from a previous
            # turn) is dropped rather than matched, so it can never resolve the wrong wait

    def drain_mic(self) -> None:
        """Drop audio left over from a previous turn so it is never transcribed as this turn's answer."""
        while not self._mic.empty():
            self._mic.get_nowait()

    async def get_mic_frame(self, timeout_s: float) -> bytes | None:
        try:
            frame = await asyncio.wait_for(self._mic.get(), timeout=timeout_s)
        except asyncio.TimeoutError:
            return None
        if frame is None:
            raise WebSocketDisconnect()
        return frame


PLAYED_TIMEOUT_S = 30.0


class PlaybackTimeout(Exception):
    """The browser never confirmed it played the audio (muted tab, hung page): the session cannot continue."""


class BrowserSpeaker:
    """Speaker over the WS bridge: sends `play` + the WAV bytes, waits for `played`."""

    def __init__(self, bridge: _WSBridge, tts, turn: _Turn, played_timeout_s: float | None = None):
        self._bridge = bridge
        self._tts = tts
        self._turn = turn
        self._played_timeout_s = played_timeout_s

    async def speak(self, text: str, lang: str) -> float:
        self._turn.value += 1
        wav, duration_s = await self._tts.synth(text, lang)
        await self._bridge.send_json({"type": "play", "turn": self._turn.value, "mime": "audio/wav", "duration_s": duration_s})
        await self._bridge.send_bytes(wav)
        timeout = self._played_timeout_s if self._played_timeout_s is not None else PLAYED_TIMEOUT_S
        if await self._bridge.wait_for_control("played", timeout, turn=self._turn.value) is None:
            raise PlaybackTimeout()
        return duration_s


class BrowserListener:
    """Listener over the WS bridge: sends `listening`, feeds mic frames to STT, emits
    masked `heard` captions, and returns on the first final transcript or on timeout."""

    def __init__(self, bridge: _WSBridge, stt, turn: _Turn, masker, clock=time.monotonic):
        self._bridge = bridge
        self._stt = stt
        self._turn = turn
        self._masker = masker
        self._clock = clock

    async def listen(self, no_speech_timeout_s: float = 10.0, final_timeout_s: float = 8.0) -> list[TranscriptLine]:
        self._bridge.drain_mic()
        await self._bridge.send_json({"type": "listening", "turn": self._turn.value})
        self._bridge.listening = True
        start = self._clock()
        speech_started_at: float | None = None
        try:
            while True:
                now = self._clock()
                remaining = (final_timeout_s - (now - speech_started_at)) if speech_started_at is not None else (no_speech_timeout_s - (now - start))
                if remaining <= 0:
                    return []
                frame = await self._bridge.get_mic_frame(remaining)
                if frame is None:
                    return []
                await self._stt.feed(frame)
                # Drain every event the feed produced (a real/fake STT can emit several
                # per chunk, e.g. speech_start then transcript) before waiting on more audio.
                while True:
                    event = await self._stt.next_event(timeout_s=0.05)
                    if not event:
                        break
                    if event.get("type") == "speech_start":
                        speech_started_at = self._clock()
                    elif event.get("type") == "transcript":
                        text = event.get("text", "")
                        await self._bridge.send_json({"type": "heard", "turn": self._turn.value, "text": self._masker.mask(text)})
                        if event.get("is_final"):
                            dur_s = (event.get("audio_duration_ms") or 0) / 1000
                            return [TranscriptLine(speaker="callee", text=text, t_start_s=0.0, t_end_s=dur_s)]
        finally:
            self._bridge.listening = False


async def _safe_send_error(bridge: "_WSBridge", code: str) -> None:
    try:
        await bridge.send_json({"type": "error", "code": code})
    except Exception:
        pass  # the socket may already be gone; the task-failed record is what matters


async def _run_voice_session(ws: WebSocket, verification_id: str) -> None:
    await ws.accept()
    task = _task_store.get(verification_id)
    if task is None:
        await ws.send_json({"type": "error", "code": VERIFICATION_NOT_FOUND})
        await ws.close()
        return

    if task.status != "pending":
        # a second connection must never replay a session that already ran (duplicate evidence, double audit)
        await ws.send_json({"type": "error", "code": "SESSION_ALREADY_STARTED"})
        await ws.close()
        return
    api_key = os.environ.get("GNANI_API_KEY", "")
    if not api_key:
        await ws.send_json({"type": "error", "code": "VOICE_NOT_CONFIGURED"})
        await ws.close()
        _task_store.save(task.model_copy(update={"status": "failed"}))
        return
    _task_store.save(task.model_copy(update={"status": "calling"}))

    bridge = _WSBridge(ws)
    bridge.start()
    tts = tts_factory(api_key)
    try:
        async with stt_factory(api_key, task.language) as stt:
            turn = _Turn()
            speaker = BrowserSpeaker(bridge, tts, turn)
            listener = BrowserListener(bridge, stt, turn, _masker)
            session = ScriptedSession(speaker, listener, channel="gnani_browser_session")
            result = await session.run(task.script, task.language)
        service = _service_for_channel("gnani_browser_session")
        completed = service.complete(verification_id, result.lines, result.turn_split_index, result.meta)
        await bridge.send_json({"type": "done", "outcome": completed.outcome, "confidence": completed.confidence})
    except (VoiceProviderError, VoiceRateLimited) as exc:
        error_code = getattr(exc, "error_type", None) or type(exc).__name__
        await _safe_send_error(bridge, error_code)
        _task_store.save(task.model_copy(update={"status": "failed"}))
    except WebSocketDisconnect:
        _task_store.save(task.model_copy(update={"status": "failed"}))
    except PlaybackTimeout:
        await _safe_send_error(bridge, "PLAYBACK_TIMEOUT")
        _task_store.save(task.model_copy(update={"status": "failed"}))
    except Exception:
        # Spec §4: "On any exception, close the socket, mark the task failed, audit nothing
        # sensitive." Covers e.g. the STT WebSocket handshake itself failing (bad key, network),
        # which raises before gnani.py gets a chance to wrap it as VoiceProviderError.
        await _safe_send_error(bridge, "VOICE_SESSION_ERROR")
        _task_store.save(task.model_copy(update={"status": "failed"}))
    finally:
        await bridge.stop()
        try:
            await ws.close()
        except Exception:
            pass


@router.websocket("/ws/verifications/{verification_id}/session")
async def verification_session_ws(websocket: WebSocket, verification_id: str) -> None:
    await _run_voice_session(websocket, verification_id)
