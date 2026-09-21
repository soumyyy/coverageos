"""VoiceClient protocol and the fixture-replaying fake used by tests and the default `fake` channel."""
import json
from pathlib import Path
from typing import Protocol

from ulid import ULID

from app.clock import now_iso
from app.verification.models import CallMeta, SessionResult, TranscriptLine

DEFAULT_FIXTURES_DIR = Path(__file__).resolve().parents[4] / "fixtures" / "voice"


class VoiceClient(Protocol):
    async def run(self, script: str, language: str) -> SessionResult: ...


class FakeVoiceClient:
    """Replays fixtures/voice/<scenario>.json; channel="fake"."""

    def __init__(self, scenario: str, fixtures_dir: Path = DEFAULT_FIXTURES_DIR):
        self._scenario = scenario
        self._fixtures_dir = Path(fixtures_dir)

    async def run(self, script: str, language: str) -> SessionResult:
        path = self._fixtures_dir / f"{self._scenario}.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        lines = [TranscriptLine(**ln) for ln in data["lines"]]
        meta = CallMeta(
            channel="fake",
            session_id=f"fake_{ULID()}",
            started_at=now_iso(),
            language=language,
        )
        return SessionResult(lines=lines, turn_split_index=data.get("turn_split_index"), meta=meta)
