import asyncio
import json

import httpx
import pytest

from app.verification.gnani import GnaniSTTStream, GnaniTTS, VoiceProviderError, VoiceRateLimited


@pytest.fixture
def anyio_backend():
    return "asyncio"


def _wav_bytes(n_data_bytes: int) -> bytes:
    """A WAV file with the 0xFFFFFFFF streaming-header sizes the spike found."""
    header = b"RIFF" + (0xFFFFFFFF).to_bytes(4, "little") + b"WAVEfmt "
    header += (16).to_bytes(4, "little") + b"\x01\x00\x01\x00" + (16000).to_bytes(4, "little")
    header += (32000).to_bytes(4, "little") + b"\x02\x00\x10\x00"
    header += b"data" + (0xFFFFFFFF).to_bytes(4, "little")
    assert len(header) == 44
    return header + b"\x00" * n_data_bytes


class FakeSleep:
    def __init__(self):
        self.calls: list[float] = []

    async def __call__(self, seconds: float) -> None:
        self.calls.append(seconds)


class FakeClock:
    def __init__(self):
        self._t = 0.0

    def __call__(self) -> float:
        return self._t

    def advance(self, seconds: float) -> None:
        self._t += seconds


def _tts(handler, *, sleep=None, clock=None, min_gap_s=1.2) -> GnaniTTS:
    http = httpx.AsyncClient(base_url="https://api.vachana.ai", transport=httpx.MockTransport(handler))
    return GnaniTTS("secret-key", http=http, sleep=sleep or FakeSleep(), clock=clock or FakeClock(), min_gap_s=min_gap_s)


@pytest.mark.anyio
async def test_request_shape_and_headers():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["headers"] = request.headers
        captured["body"] = json.loads(request.content)
        return httpx.Response(200, content=_wav_bytes(64000))

    tts = _tts(handler)
    await tts.synth("नमस्ते", "hi-IN")

    assert captured["headers"]["X-API-Key-ID"] == "secret-key"
    assert captured["headers"]["User-Agent"] != "" and "python" not in captured["headers"]["User-Agent"].lower()
    body = captured["body"]
    assert body["text"] == "नमस्ते"
    assert body["language"] == "hi-IN"
    assert body["model"] == "timbre-v2.5"
    assert body["audio_config"] == {
        "sample_rate": 16000, "num_channels": 1, "sample_width": 2, "encoding": "linear_pcm", "container": "wav",
    }


@pytest.mark.anyio
async def test_duration_from_fabricated_wav_header():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_wav_bytes(64000))

    tts = _tts(handler)
    wav, duration_s = await tts.synth("hello", "en-IN")
    assert len(wav) == 44 + 64000
    assert duration_s == 2.0


@pytest.mark.anyio
async def test_gap_enforcement_between_rapid_calls():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_wav_bytes(0))

    sleep = FakeSleep()
    clock = FakeClock()
    tts = _tts(handler, sleep=sleep, clock=clock)
    await tts.synth("one", "en-IN")
    await tts.synth("two", "en-IN")
    assert sleep.calls, "expected a pacing sleep before the second call"
    assert sleep.calls[0] >= 1.1


@pytest.mark.anyio
async def test_429_429_200_succeeds_after_two_backoffs():
    statuses = iter([429, 429, 200])

    def handler(request: httpx.Request) -> httpx.Response:
        status = next(statuses)
        if status == 429:
            return httpx.Response(429, json={"detail": {"error_code": "RATE_LIMITED"}})
        return httpx.Response(200, content=_wav_bytes(0))

    sleep = FakeSleep()
    tts = _tts(handler, sleep=sleep)
    await tts.synth("retry me", "en-IN")
    assert sleep.calls[-2:] == [1, 2]


@pytest.mark.anyio
async def test_429_four_times_raises_voice_rate_limited():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"detail": {"error_code": "RATE_LIMITED"}})

    tts = _tts(handler, sleep=FakeSleep())
    with pytest.raises(VoiceRateLimited):
        await tts.synth("always limited", "en-IN")


@pytest.mark.anyio
async def test_401_raises_provider_error_without_leaking_key():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"type": "INVALID_API_KEY", "message": "Invalid API key"}})

    tts = _tts(handler)
    with pytest.raises(VoiceProviderError) as exc_info:
        await tts.synth("bad key", "en-IN")
    assert "secret-key" not in str(exc_info.value)
    assert exc_info.value.status == 401


@pytest.mark.anyio
async def test_cache_avoids_second_http_call():
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(200, content=_wav_bytes(0))

    tts = _tts(handler)
    await tts.synth("same text", "hi-IN")
    await tts.synth("same text", "hi-IN")
    assert calls["n"] == 1


class FakeWebSocket:
    def __init__(self, incoming: list[str]):
        self.sent: list[bytes] = []
        self._incoming = list(incoming)
        self.closed = False

    async def send(self, data: bytes) -> None:
        self.sent.append(data)

    async def recv(self) -> str:
        if not self._incoming:
            await asyncio.sleep(1000)  # never resolves within a test timeout
        return self._incoming.pop(0)

    async def close(self) -> None:
        self.closed = True


class FakeConnect:
    def __init__(self, ws: FakeWebSocket):
        self._ws = ws
        self.calls: list[dict] = []

    async def __call__(self, uri: str, **kwargs):
        self.calls.append({"uri": uri, **kwargs})
        return self._ws


@pytest.mark.anyio
async def test_feed_frames_into_1024_byte_chunks():
    ws = FakeWebSocket(incoming=[])
    connect = FakeConnect(ws)
    async with GnaniSTTStream("secret-key", "hi-IN", connect=connect) as stream:
        await stream.feed(b"\x00" * 2500)
    assert [len(f) for f in ws.sent] == [1024, 1024, 452]


@pytest.mark.anyio
async def test_connect_receives_api_key_and_lang_headers():
    ws = FakeWebSocket(incoming=[])
    connect = FakeConnect(ws)
    async with GnaniSTTStream("secret-key", "hi-IN", connect=connect):
        pass
    headers = connect.calls[0]["additional_headers"]
    assert headers["x-api-key-id"] == "secret-key"
    assert headers["lang_code"] == "hi-IN"


@pytest.mark.anyio
async def test_next_event_returns_parsed_transcript_json():
    transcript = {"type": "transcript", "text": "हाँ सही है", "audio_duration_ms": 1632.0, "is_final": True}
    ws = FakeWebSocket(incoming=[json.dumps(transcript)])
    connect = FakeConnect(ws)
    async with GnaniSTTStream("secret-key", "hi-IN", connect=connect) as stream:
        event = await stream.next_event(timeout_s=1.0)
    assert event == transcript
