import pytest

from app.verification.models import TranscriptLine
from app.verification.session import ScriptedSession


class FakeSpeaker:
    def __init__(self, duration_s: float = 3.0):
        self.spoken: list[str] = []
        self._duration_s = duration_s

    async def speak(self, text: str, lang: str) -> float:
        self.spoken.append(text)
        return self._duration_s


class ScriptedListener:
    def __init__(self, turns: list[list[TranscriptLine]]):
        self._turns = list(turns)
        self.calls: list[dict] = []

    async def listen(self, no_speech_timeout_s: float = 10.0, final_timeout_s: float = 8.0) -> list[TranscriptLine]:
        self.calls.append({"no_speech_timeout_s": no_speech_timeout_s, "final_timeout_s": final_timeout_s})
        return self._turns.pop(0) if self._turns else []


def _line(text: str, speaker: str = "callee", t=0.0) -> TranscriptLine:
    return TranscriptLine(speaker=speaker, text=text, t_start_s=t, t_end_s=t + 1.0)


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_yes_then_yes_confirm_back_is_haan():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[_line("haan")], [_line("haan, sahi hai")]])
    session = ScriptedSession(speaker, listener, channel="fake")
    result = await session.run("SCRIPT", "hi-IN")
    assert speaker.spoken == ["SCRIPT", "मैंने सुना: हाँ। क्या यह सही है?"]
    callee_lines = [ln for ln in result.lines if ln.speaker == "callee"]
    assert len(callee_lines) == 2
    assert result.turn_split_index is not None
    assert result.lines[result.turn_split_index].speaker == "agent"


@pytest.mark.anyio
async def test_no_then_yes_confirm_back_is_na():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[_line("nahi")], [_line("haan sahi hai")]])
    session = ScriptedSession(speaker, listener, channel="fake")
    await session.run("SCRIPT", "hi-IN")
    assert speaker.spoken[1] == "मैंने सुना: ना। क्या यह सही है?"


@pytest.mark.anyio
async def test_silence_in_turn1_skips_confirm_back():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[]])
    session = ScriptedSession(speaker, listener, channel="fake")
    result = await session.run("SCRIPT", "hi-IN")
    assert speaker.spoken == ["SCRIPT"]
    assert result.turn_split_index is None
    assert len(listener.calls) == 1


@pytest.mark.anyio
async def test_unclear_turn1_skips_confirm_back():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[_line("haan nahi")]])
    session = ScriptedSession(speaker, listener, channel="fake")
    result = await session.run("SCRIPT", "hi-IN")
    assert speaker.spoken == ["SCRIPT"]
    assert result.turn_split_index is None


@pytest.mark.anyio
async def test_no_speech_timeout_passed_to_listener():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[_line("haan")], [_line("haan")]])
    session = ScriptedSession(speaker, listener, channel="fake")
    await session.run("SCRIPT", "hi-IN")
    assert listener.calls[0]["no_speech_timeout_s"] == 10.0


@pytest.mark.anyio
async def test_agent_line_text_equals_spoken_text_exactly():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[_line("haan")], [_line("haan")]])
    session = ScriptedSession(speaker, listener, channel="fake")
    result = await session.run("EXACT SCRIPT TEXT", "hi-IN")
    agent_lines = [ln for ln in result.lines if ln.speaker == "agent"]
    assert agent_lines[0].text == "EXACT SCRIPT TEXT"
    assert agent_lines[1].text == "मैंने सुना: हाँ। क्या यह सही है?"


@pytest.mark.anyio
async def test_meta_channel_and_language():
    speaker = FakeSpeaker()
    listener = ScriptedListener([[_line("haan")], [_line("haan")]])
    session = ScriptedSession(speaker, listener, channel="gnani_browser_session")
    result = await session.run("SCRIPT", "hi-IN")
    assert result.meta.channel == "gnani_browser_session"
    assert result.meta.language == "hi-IN"
