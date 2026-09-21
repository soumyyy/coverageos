from typing import Literal
from app.contracts.common import Model


class TranscriptLine(Model):
    speaker: Literal["agent", "callee"]
    text: str
    t_start_s: float
    t_end_s: float


class CallMeta(Model):
    channel: Literal["gnani_outbound_call", "gnani_browser_session", "fake"]
    session_id: str
    started_at: str
    language: Literal["hi-IN", "en-IN"]
    audio_sha256: str | None = None


class SessionResult(Model):
    lines: list[TranscriptLine]
    turn_split_index: int | None  # turn 2 starts at this index
    meta: CallMeta
