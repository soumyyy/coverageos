"""Telegram Bot API as the user channel (WhatsApp sending is blocked: Meta needs business verification and Twilio
needs a paid account). Telegram voice notes are Ogg/Opus, the same format Gnani reads and writes, so voice works
both ways without transcoding. The relay normalises updates into the same inbox items as WhatsApp."""
import httpx

API = "https://api.telegram.org"


class Telegram:
    def __init__(self, token: str, http: httpx.AsyncClient):
        self.token, self.http = token, http

    @property
    def configured(self) -> bool:
        return bool(self.token)

    def _url(self, method: str) -> str:
        return f"{API}/bot{self.token}/{method}"

    async def download(self, file_id: str) -> tuple[bytes, str]:
        meta = await self.http.get(self._url("getFile"), params={"file_id": file_id}, timeout=30)
        meta.raise_for_status()
        path = meta.json()["result"]["file_path"]
        audio = await self.http.get(f"{API}/file/bot{self.token}/{path}", timeout=60)
        audio.raise_for_status()
        return audio.content, "audio/ogg"

    async def _call(self, method: str, **kw) -> dict:
        r = await self.http.post(self._url(method), timeout=30, **kw)
        data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        ok = r.status_code == 200 and data.get("ok") is True
        result = data.get("result")
        sid = str(result.get("message_id", "")) if isinstance(result, dict) else ""
        return {"ok": ok, "sid": sid or None,
                "error": None if ok else data.get("description") or f"HTTP {r.status_code}"}

    async def send_text(self, chat_id: str, text: str) -> dict:
        return await self._call("sendMessage", json={"chat_id": chat_id, "text": text})

    async def send_voice(self, chat_id: str, ogg: bytes) -> dict:
        return await self._call("sendVoice", data={"chat_id": chat_id},
                                files={"voice": ("reply.ogg", ogg, "audio/ogg")})

    async def set_webhook(self, url: str, secret: str) -> dict:
        return await self._call("setWebhook", json={"url": url, "secret_token": secret,
                                                    "allowed_updates": ["message"], "drop_pending_updates": True})
