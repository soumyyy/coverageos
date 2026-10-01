"""Real Gnani speech APIs (not mocked). Text-to-speech returns Ogg/Opus, which WhatsApp plays as a voice note;
speech-to-text accepts the Ogg/Opus voice notes WhatsApp sends, so no transcoding is needed. API facts from
services/voice/spike/README.md: base https://api.vachana.ai, header X-API-Key-ID, a non-default User-Agent, and
429 on bursts. The key is never logged or put in an error message."""
import asyncio

import httpx

GNANI_BASE_URL = "https://api.vachana.ai"
USER_AGENT = "Coverage-Relay/1.0 (+https://coverage.eclipsn.com)"
BACKOFFS_S = (1, 2, 4)


class GnaniError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(f"Gnani error: status={status} {detail}")
        self.status = status
        self.detail = detail


class Gnani:
    def __init__(self, api_key: str, voice: str, http: httpx.AsyncClient, sleep=asyncio.sleep):
        self._key, self._voice, self._http, self._sleep = api_key, voice, http, sleep

    @property
    def configured(self) -> bool:
        return bool(self._key)

    def _headers(self) -> dict:
        return {"X-API-Key-ID": self._key, "User-Agent": USER_AGENT}

    async def _post(self, path: str, **kw) -> httpx.Response:
        if not self._key:
            raise GnaniError(503, "GNANI_API_KEY is not set")
        resp = None
        for wait in (0, *BACKOFFS_S):
            if wait:
                await self._sleep(wait)
            resp = await self._http.post(f"{GNANI_BASE_URL}{path}", headers=self._headers(), timeout=60, **kw)
            if resp.status_code != 429:
                return resp
        return resp

    async def speak(self, text: str, language: str) -> bytes:
        body = {"text": text, "voice": self._voice, "model": "timbre-v2.5", "language": language, "speed": 1.0,
                "audio_config": {"sample_rate": 16000, "num_channels": 1, "encoding": "oggopus", "container": "ogg"}}
        resp = await self._post("/api/v1/tts/inference", json=body)
        if resp.status_code != 200 or not resp.content.startswith(b"OggS"):
            raise GnaniError(resp.status_code, _detail(resp))
        return resp.content

    async def transcribe(self, audio: bytes, mime: str, language: str) -> dict:
        files = {"audio_file": ("voice.ogg", audio, mime or "audio/ogg")}
        resp = await self._post("/stt/v3", files=files, data={"language_code": language, "format": "verbatim"})
        if resp.status_code != 200:
            raise GnaniError(resp.status_code, _detail(resp))
        body = resp.json()
        if not body.get("success", True):
            raise GnaniError(resp.status_code, _detail(resp))
        return {"transcript": (body.get("transcript") or "").strip(), "request_id": body.get("request_id"),
                "model": body.get("model"), "language": language}


def _detail(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        err = data.get("error")
        return str((err or {}).get("type") if isinstance(err, dict) else data.get("message") or "unknown")
    except Exception:
        return "non-JSON response"
