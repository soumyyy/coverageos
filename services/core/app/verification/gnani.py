"""Gnani TTS and STT clients (server side). The API key never reaches the browser
and is never logged or included in an exception message. See services/voice/spike/README.md
for the API facts this implements: base https://api.vachana.ai, header X-API-Key-ID
(lowercase x-api-key-id on the WebSocket upgrade), a non-default User-Agent (Cloudflare
blocks the default Python one), and a third-back-to-back-request rate limit.
"""
import asyncio
import json
import time
from typing import Any

import httpx
import websockets

USER_AGENT = "CoverageOS-Voice/1.0 (+https://github.com/soumyyy/coverageos)"
TTS_BASE_URL = "https://api.vachana.ai"
STT_WS_URL = "wss://api.vachana.ai/stt/v3/stream"
BACKOFFS_S = (1, 2, 4)
WAV_HEADER_BYTES = 44  # Gnani's streaming WAV header carries 0xFFFFFFFF sizes; derive duration from byte count


class VoiceRateLimited(Exception):
    """Raised after 429 on every retry (spec: pace >= 1.2s, back off 1s/2s/4s, then give up)."""


class VoiceProviderError(Exception):
    """A non-200, non-429 Gnani response. Never carries the request body or the API key."""

    def __init__(self, status: int, error_type: str):
        super().__init__(f"Gnani provider error: status={status} type={error_type}")
        self.status = status
        self.error_type = error_type


def _error_type(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        return str(data.get("error", {}).get("type") or data.get("message") or "unknown")
    except Exception:
        return "unknown"


class GnaniTTS:
    def __init__(
        self,
        api_key: str,
        *,
        voice: str = "Chitra",
        min_gap_s: float = 1.2,
        http: httpx.AsyncClient | None = None,
        sleep=asyncio.sleep,
        clock=time.monotonic,
    ):
        self._api_key = api_key
        self._voice = voice
        self._min_gap_s = min_gap_s
        self._http = http or httpx.AsyncClient(base_url=TTS_BASE_URL)
        self._sleep = sleep
        self._clock = clock
        self._last_call_at: float | None = None
        self._cache: dict[tuple[str, str], tuple[bytes, float]] = {}

    async def _pace(self) -> None:
        if self._last_call_at is not None:
            wait = self._min_gap_s - (self._clock() - self._last_call_at)
            if wait > 0:
                await self._sleep(wait)
        self._last_call_at = self._clock()

    async def synth(self, text: str, lang: str) -> tuple[bytes, float]:
        key = (text, lang)
        if key in self._cache:
            return self._cache[key]

        await self._pace()
        body: dict[str, Any] = {
            "text": text, "voice": self._voice, "model": "timbre-v2.5", "language": lang, "speed": 1.0,
            "audio_config": {
                "sample_rate": 16000, "num_channels": 1, "sample_width": 2,
                "encoding": "linear_pcm", "container": "wav",
            },
        }
        headers = {"X-API-Key-ID": self._api_key, "User-Agent": USER_AGENT}

        for wait in (0, *BACKOFFS_S):
            if wait:
                await self._sleep(wait)
            resp = await self._http.post("/api/v1/tts/inference", json=body, headers=headers)
            if resp.status_code == 200:
                wav = resp.content
                duration_s = (len(wav) - WAV_HEADER_BYTES) / 32000
                self._cache[key] = (wav, duration_s)
                return wav, duration_s
            if resp.status_code == 429:
                continue
            raise VoiceProviderError(resp.status_code, _error_type(resp))
        raise VoiceRateLimited("Gnani TTS rate limited after 3 retries")


class GnaniSTTStream:
    def __init__(self, api_key: str, lang: str, *, connect=websockets.connect):
        self._api_key = api_key
        self._lang = lang
        self._connect = connect
        self._ws = None

    async def __aenter__(self) -> "GnaniSTTStream":
        self._ws = await self._connect(
            STT_WS_URL,
            additional_headers={
                "x-api-key-id": self._api_key,
                "lang_code": self._lang,
                "x-sample-rate": "16000",
            },
            user_agent_header=USER_AGENT,
        )
        return self

    async def __aexit__(self, *exc_info) -> None:
        if self._ws is not None:
            await self._ws.close()

    async def feed(self, pcm: bytes) -> None:
        for i in range(0, len(pcm), 1024):
            await self._ws.send(pcm[i:i + 1024])

    async def next_event(self, timeout_s: float) -> dict | None:
        try:
            message = await asyncio.wait_for(self._ws.recv(), timeout=timeout_s)
        except (TimeoutError, asyncio.TimeoutError):
            return None
        return json.loads(message)
