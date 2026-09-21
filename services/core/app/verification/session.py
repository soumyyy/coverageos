"""Transport-agnostic two-turn voice session engine. Implements VoiceClient over any
Speaker/Listener pair (browser WebSocket bridge, or fakes in tests). No network here.
"""
import time
from typing import Protocol

from ulid import ULID

from app.clock import now_iso
from app.verification.classify import classify_turn
from app.verification.models import CallMeta, SessionResult, TranscriptLine
from app.verification.scripts import confirm_back_text


class Speaker(Protocol):
    async def speak(self, text: str, lang: str) -> float: ...  # plays it, returns duration seconds


class Listener(Protocol):
    async def listen(self, no_speech_timeout_s: float = 10.0, final_timeout_s: float = 8.0) -> list[TranscriptLine]: ...  # [] on silence


def _shift(lines: list[TranscriptLine], offset: float) -> list[TranscriptLine]:
    return [ln.model_copy(update={"t_start_s": ln.t_start_s + offset, "t_end_s": ln.t_end_s + offset}) for ln in lines]


class ScriptedSession:
    """Implements VoiceClient: speak(script) -> listen() = turn 1 -> classify turn 1 alone;
    if silent or unclear, stop (no confirm-back, ruling 3/4) -> else speak(confirm_back_text)
    -> listen() = turn 2."""

    def __init__(self, speaker: Speaker, listener: Listener, *, channel: str, clock=time.monotonic):
        self._speaker = speaker
        self._listener = listener
        self._channel = channel
        self._clock = clock

    async def run(self, script: str, language: str) -> SessionResult:
        t = 0.0
        lines: list[TranscriptLine] = []

        dur = await self._speaker.speak(script, language)
        lines.append(TranscriptLine(speaker="agent", text=script, t_start_s=t, t_end_s=t + dur))
        t += dur

        turn1 = _shift(await self._listener.listen(no_speech_timeout_s=10.0, final_timeout_s=8.0), t)
        lines += turn1
        if turn1:
            t = max(ln.t_end_s for ln in turn1)
        turn1_result = classify_turn(turn1)

        turn_split_index: int | None = None
        if turn1_result not in ("silent", "unclear"):
            heard = "yes" if turn1_result == "yes" else "no"
            confirm_text = confirm_back_text(heard, language)
            confirm_dur = await self._speaker.speak(confirm_text, language)
            turn_split_index = len(lines)
            lines.append(TranscriptLine(speaker="agent", text=confirm_text, t_start_s=t, t_end_s=t + confirm_dur))
            t += confirm_dur

            turn2 = _shift(await self._listener.listen(no_speech_timeout_s=10.0, final_timeout_s=8.0), t)
            lines += turn2

        meta = CallMeta(channel=self._channel, session_id=f"{self._channel}_{ULID()}", started_at=now_iso(), language=language)
        return SessionResult(lines=lines, turn_split_index=turn_split_index, meta=meta)
