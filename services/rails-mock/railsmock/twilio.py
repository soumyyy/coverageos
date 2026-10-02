"""Twilio WhatsApp (sandbox) as the WhatsApp transport while Meta keeps the business account locked pending
business verification. Same real WhatsApp on the user's phone; the relay normalises Twilio's form webhooks into
the same inbox items as Meta's, so the agent sees no difference."""
import base64
import hashlib
import hmac

import httpx

API = "https://api.twilio.com/2010-04-01"


def signature_ok(auth_token: str, url: str, params: dict[str, str], header: str) -> bool:
    """X-Twilio-Signature: base64(HMAC-SHA1(auth_token, url + sorted key+value pairs))."""
    if not auth_token or not header:
        return False
    payload = url + "".join(k + params[k] for k in sorted(params))
    expected = base64.b64encode(hmac.new(auth_token.encode(), payload.encode(), hashlib.sha1).digest()).decode()
    return hmac.compare_digest(expected, header)


def bare(number: str) -> str:
    """'whatsapp:+917984324693' -> '917984324693'."""
    return number.removeprefix("whatsapp:").lstrip("+")


class Twilio:
    def __init__(self, sid: str, token: str, from_number: str, http: httpx.AsyncClient):
        self.sid, self.token, self.from_number, self.http = sid, token, from_number, http

    @property
    def configured(self) -> bool:
        return bool(self.sid and self.token and self.from_number)

    async def download(self, url: str) -> tuple[bytes, str]:
        r = await self.http.get(url, auth=(self.sid, self.token), follow_redirects=True, timeout=60)
        r.raise_for_status()
        return r.content, r.headers.get("content-type", "audio/ogg").split(";")[0]

    async def send(self, to: str, body: str | None = None, media_url: str | None = None,
                   status_callback: str | None = None) -> dict:
        data = {"From": f"whatsapp:+{self.from_number.lstrip('+')}", "To": f"whatsapp:+{bare(to)}"}
        if body:
            data["Body"] = body
        if media_url:
            data["MediaUrl"] = media_url
        if status_callback:
            data["StatusCallback"] = status_callback
        r = await self.http.post(f"{API}/Accounts/{self.sid}/Messages.json", data=data, auth=(self.sid, self.token), timeout=30)
        body_json = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        return {"ok": r.status_code in (200, 201), "status_code": r.status_code, "sid": body_json.get("sid"),
                "status": body_json.get("status"), "error_code": body_json.get("code"), "error": body_json.get("message")}
