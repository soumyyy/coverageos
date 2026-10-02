"""WhatsApp relay: plumbing between the real WhatsApp (Meta Cloud API), the real Gnani speech APIs and the agent on
AgenticOrg. It makes no decisions.

Inbound:  Meta webhook -> verify signature -> de-duplicate -> (voice note) download + Gnani speech-to-text
          -> store in the inbox -> trigger the agent run on AgenticOrg (if configured).
Outbound: the agent sends WhatsApp messages with the platform's own WhatsApp connector. For a voice reply it first
          calls POST /relay/v1/speak, which turns text into a Gnani voice note and returns a public audio URL.

Transports: Telegram (/telegram/webhook, the demo channel), Meta Cloud API (/whatsapp/webhook) and the Twilio
WhatsApp sandbox (/twilio/whatsapp). All become the same inbox items. Replies go out through RELAY_SEND_PROVIDER:
telegram, because WhatsApp sending needs Meta business verification or a paid Twilio account.

Routes: GET/POST /whatsapp/webhook (Meta), POST /twilio/whatsapp and /twilio/status (Twilio), GET /media/{id}.ogg
(public audio), and the /relay connector (x-api-key): GET /v1/inbox, POST /v1/inbox/{id}/ack, POST /v1/speak,
POST /v1/send."""
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, PlainTextResponse, Response
from pydantic import BaseModel, Field

from railsmock import telegram, twilio
from railsmock.config import Settings
from railsmock.store import Store
from railsmock.voice import Gnani, GnaniError

GRAPH = "https://graph.facebook.com/v21.0"
NS_INBOX, NS_SEEN, NS_EVENT = "relay_inbox", "relay_seen", "relay_event"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class SpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1500, description="What to say, in the listener's language")
    language: str = Field(default="hi-IN", description="Gnani language code, e.g. hi-IN, en-IN, ta-IN")


class SendRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1500, description="The reply, in the policyholder's language")
    language: str = Field(default="hi-IN", description="Gnani language code for the voice note")
    voice: bool = Field(default=True, description="Also send the reply as a Gnani voice note")
    to: str | None = Field(default=None, description="Chat id or number; defaults to the policyholder")


class Relay:
    def __init__(self, settings: Settings, store: Store, http: httpx.AsyncClient):
        self.s, self.store, self.http = settings, store, http
        self.gnani = Gnani(settings.gnani_api_key, settings.gnani_voice, http)
        self.telegram = telegram.Telegram(settings.telegram_bot_token, http)
        self.twilio = twilio.Twilio(settings.twilio_account_sid, settings.twilio_auth_token,
                                    settings.twilio_whatsapp_from, http)
        self.media = Path(settings.media_dir)
        self.media.mkdir(parents=True, exist_ok=True)

    def log(self, kind: str, **data) -> None:
        seq = self.store.next_seq("relay_event")
        self.store.put(NS_EVENT, f"{seq:08d}", {"seq": seq, "at": _now(), "kind": kind, **data})

    def signature_ok(self, body: bytes, header: str) -> bool:
        if not self.s.whatsapp_app_secret or not header.startswith("sha256="):
            return False
        expected = hmac.new(self.s.whatsapp_app_secret.encode(), body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(header.removeprefix("sha256="), expected)

    async def download_media(self, media_id: str) -> tuple[bytes, str]:
        auth = {"Authorization": f"Bearer {self.s.whatsapp_access_token}"}
        meta = await self.http.get(f"{GRAPH}/{media_id}", headers=auth, timeout=30)
        meta.raise_for_status()
        info = meta.json()
        audio = await self.http.get(info["url"], headers=auth, timeout=60)
        audio.raise_for_status()
        return audio.content, info.get("mime_type", "audio/ogg").split(";")[0]

    async def handle_message(self, msg: dict, contact_name: str | None) -> None:
        msg_id = msg.get("id", "")
        if not msg_id or self.store.get(NS_SEEN, msg_id):
            return                                    # Meta retries webhooks; process each message once
        self.store.put(NS_SEEN, msg_id, True)
        sender = msg.get("from", "")
        kind = msg.get("type", "unknown")
        item = {"message_id": msg_id, "from": sender, "contact_name": contact_name,
                "is_policyholder": sender == self.s.policyholder_phone, "type": kind,
                "received_at": datetime.fromtimestamp(int(msg.get("timestamp", "0")), timezone.utc)
                .isoformat().replace("+00:00", "Z") if msg.get("timestamp") else _now(),
                "text": None, "transcript": None, "stt": None, "error": None, "status": "new"}
        if kind == "text":
            item["text"] = msg.get("text", {}).get("body", "")
        elif kind == "button":
            item["text"] = msg.get("button", {}).get("text", "")
        elif kind == "interactive":
            reply = msg.get("interactive", {})
            item["text"] = (reply.get("button_reply") or reply.get("list_reply") or {}).get("title", "")
        elif kind == "audio":
            await self.transcribe_into(item, lambda: self.download_media(msg["audio"]["id"]))
        else:
            item["error"] = f"unsupported message type: {kind}"
        await self.finish(item)

    async def transcribe_into(self, item: dict, fetch) -> None:
        try:
            audio, mime = await fetch()
            stt = await self.gnani.transcribe(audio, mime, self.s.stt_language)
            item.update(transcript=stt["transcript"], stt={k: stt[k] for k in ("request_id", "model", "language")})
        except (httpx.HTTPError, GnaniError, KeyError) as exc:
            item["error"] = f"voice note could not be transcribed: {type(exc).__name__}"

    async def finish(self, item: dict) -> None:
        self.store.put(NS_INBOX, item["message_id"], item)
        self.log("inbound", **{k: item[k] for k in ("message_id", "from", "type", "text", "transcript", "error")},
                 transport=item.get("transport", "meta"))
        await self.trigger_agent(item)

    async def handle_twilio(self, form: dict[str, str]) -> None:
        sid = form.get("MessageSid", "")
        if not sid or self.store.get(NS_SEEN, sid):
            return
        self.store.put(NS_SEEN, sid, True)
        sender = twilio.bare(form.get("From", ""))
        media = int(form.get("NumMedia", "0") or 0)
        mime = form.get("MediaContentType0", "")
        kind = "audio" if media and mime.startswith("audio/") else ("text" if not media else "unsupported_media")
        item = {"message_id": sid, "from": sender, "contact_name": form.get("ProfileName"), "transport": "twilio",
                "is_policyholder": sender == self.s.policyholder_phone, "type": kind, "received_at": _now(),
                "text": form.get("Body") or None, "transcript": None, "stt": None, "error": None, "status": "new"}
        if kind == "audio":
            await self.transcribe_into(item, lambda: self.twilio.download(form["MediaUrl0"]))
        elif kind == "unsupported_media":
            item["error"] = f"unsupported media type: {mime}"
        await self.finish(item)

    async def handle_telegram(self, update: dict) -> None:
        msg = update.get("message") or {}
        key = f"tg:{update.get('update_id')}"
        if not msg or self.store.get(NS_SEEN, key):
            return                                    # Telegram retries until we answer 200; process once
        self.store.put(NS_SEEN, key, True)
        chat = str(msg.get("chat", {}).get("id", ""))
        sender = msg.get("from", {})
        voice = msg.get("voice") or msg.get("audio")
        kind = "audio" if voice else ("text" if "text" in msg else "unsupported_media")
        item = {"message_id": f"tg-{chat}-{msg.get('message_id')}", "from": chat, "transport": "telegram",
                "contact_name": " ".join(filter(None, [sender.get("first_name"), sender.get("last_name")])) or None,
                "is_policyholder": bool(self.s.telegram_policyholder_chat_id) and chat == self.s.telegram_policyholder_chat_id,
                "type": kind, "received_at": datetime.fromtimestamp(int(msg.get("date", 0)), timezone.utc)
                .isoformat().replace("+00:00", "Z") if msg.get("date") else _now(),
                "text": msg.get("text"), "transcript": None, "stt": None, "error": None, "status": "new"}
        if voice:
            await self.transcribe_into(item, lambda: self.telegram.download(voice["file_id"]))
        elif kind == "unsupported_media":
            item["error"] = "unsupported message type (send text or a voice note)"
        await self.finish(item)

    async def speak_audio(self, text: str, language: str) -> tuple[str, bytes]:
        audio = await self.gnani.speak(text, language)
        name = f"{secrets.token_urlsafe(16)}.ogg"
        (self.media / name).write_bytes(audio)
        self.log("speak", language=language, chars=len(text), file=name)
        return f"{self.s.public_base_url}/media/{name}", audio

    async def speak_to_file(self, text: str, language: str) -> str:
        return (await self.speak_audio(text, language))[0]

    async def send(self, req: "SendRequest") -> dict:
        provider = self.s.send_provider
        to = req.to or (self.s.telegram_policyholder_chat_id if provider == "telegram" else self.s.policyholder_phone)
        audio_url, audio, results = None, None, []
        if req.voice:
            try:
                audio_url, audio = await self.speak_audio(req.text, req.language)
            except GnaniError as exc:
                results.append({"kind": "voice", "ok": False, "error": f"Gnani TTS failed ({exc.status})"})
        if provider == "telegram":
            if not (self.telegram.configured and to):
                raise HTTPException(503, {"code": "TELEGRAM_NOT_CONFIGURED",
                                          "message": "Set TELEGRAM_BOT_TOKEN and TELEGRAM_POLICYHOLDER_CHAT_ID"})
            if audio:
                results.append({"kind": "voice", **await self.telegram.send_voice(to, audio)})
            results.append({"kind": "text", **await self.telegram.send_text(to, req.text)})
        elif provider == "twilio":
            if not self.twilio.configured:
                raise HTTPException(503, {"code": "TWILIO_NOT_CONFIGURED"})
            # Trial accounts reject StatusCallback ("limited parameter access"); delivery shows in the Twilio console.
            callback = f"{self.s.public_base_url}/twilio/status" if self.s.twilio_status_callback else None
            if audio_url:
                results.append({"kind": "voice", **await self.twilio.send(to, media_url=audio_url, status_callback=callback)})
            results.append({"kind": "text", **await self.twilio.send(to, body=req.text, status_callback=callback)})
        else:
            results += await self._send_meta(to, req.text, audio_url)
        self.log("outbound", to=to, provider=self.s.send_provider, text=req.text, audio_url=audio_url,
                 results=[{k: r.get(k) for k in ("kind", "ok", "sid", "error")} for r in results])
        return {"to": to, "provider": self.s.send_provider, "audio_url": audio_url, "results": results,
                "delivered_to_provider": all(r.get("ok") for r in results)}

    async def _send_meta(self, to: str, text: str, audio_url: str | None) -> list[dict]:
        url = f"{GRAPH}/{self.s.whatsapp_phone_number_id}/messages"
        auth = {"Authorization": f"Bearer {self.s.whatsapp_access_token}"}
        out = []
        bodies = ([("voice", {"type": "audio", "audio": {"link": audio_url}})] if audio_url else []) + \
                 [("text", {"type": "text", "text": {"body": text}})]
        for kind, body in bodies:
            r = await self.http.post(url, headers=auth, json={"messaging_product": "whatsapp", "to": to, **body}, timeout=30)
            data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
            out.append({"kind": kind, "ok": r.status_code == 200, "sid": (data.get("messages") or [{}])[0].get("id"),
                        "error": (data.get("error") or {}).get("message")})
        return out

    async def trigger_agent(self, item: dict) -> None:
        s = self.s
        if not (s.agenticorg_base_url and s.agenticorg_api_key and s.agenticorg_agent_id):
            return                                    # the agent polls GET /relay/v1/inbox instead
        said = item["transcript"] if item["type"] == "audio" else item["text"]
        who = "the policyholder" if item["is_policyholder"] else f"an unregistered number ({item['from']})"
        task = (f"New WhatsApp {'voice note' if item['type'] == 'audio' else 'message'} from {who}: "
                f"\"{said or ''}\"" + (f" [relay error: {item['error']}]" if item["error"] else ""))
        payload = {"action": "process", "inputs": {"task": task, "channel": "whatsapp", **{
            k: item[k] for k in ("message_id", "from", "is_policyholder", "type", "text", "transcript", "received_at", "error")}}}
        try:
            r = await self.http.post(f"{s.agenticorg_base_url}/api/v1/agents/{s.agenticorg_agent_id}/run",
                                     headers={"Authorization": f"Bearer {s.agenticorg_api_key}"}, json=payload, timeout=120)
            self.log("agent_triggered", message_id=item["message_id"], status=r.status_code)
        except httpx.HTTPError as exc:
            self.log("agent_trigger_failed", message_id=item["message_id"], error=type(exc).__name__)

    async def handle_webhook(self, payload: dict) -> None:
        for entry in payload.get("entry", []):
            for change in entry.get("changes", []):
                value = change.get("value", {})
                names = {c.get("wa_id"): c.get("profile", {}).get("name") for c in value.get("contacts", [])}
                for msg in value.get("messages", []):
                    await self.handle_message(msg, names.get(msg.get("from")))
                for st in value.get("statuses", []):
                    self.log("status", message_id=st.get("id"), status=st.get("status"), to=st.get("recipient_id"),
                             errors=st.get("errors"))


def mount(app: FastAPI, settings: Settings, store: Store, http: httpx.AsyncClient) -> Relay:
    relay = Relay(settings, store, http)

    @app.get("/whatsapp/webhook", include_in_schema=False)
    def verify(mode: str = Query("", alias="hub.mode"), token: str = Query("", alias="hub.verify_token"),
               challenge: str = Query("", alias="hub.challenge")):
        if mode == "subscribe" and settings.whatsapp_verify_token and hmac.compare_digest(token, settings.whatsapp_verify_token):
            return PlainTextResponse(challenge)
        raise HTTPException(403, "verification failed")

    @app.post("/whatsapp/webhook", include_in_schema=False)
    async def receive(request: Request, background: BackgroundTasks,
                      x_hub_signature_256: str = Header(default="")):
        body = await request.body()
        if not relay.signature_ok(body, x_hub_signature_256):
            raise HTTPException(401, "bad signature")
        background.add_task(relay.handle_webhook, json.loads(body))
        return {"status": "received"}                # answer Meta fast; process after the response

    @app.post("/telegram/webhook", include_in_schema=False)
    async def telegram_inbound(request: Request, background: BackgroundTasks,
                               x_telegram_bot_api_secret_token: str = Header(default="")):
        if not settings.telegram_webhook_secret or not hmac.compare_digest(
                x_telegram_bot_api_secret_token, settings.telegram_webhook_secret):
            raise HTTPException(401, "bad secret")
        background.add_task(relay.handle_telegram, await request.json())
        return {"ok": True}

    @app.post("/twilio/whatsapp", include_in_schema=False)
    async def twilio_inbound(request: Request, background: BackgroundTasks,
                             x_twilio_signature: str = Header(default="")):
        form = {k: str(v) for k, v in (await request.form()).items()}
        if not twilio.signature_ok(settings.twilio_auth_token, f"{settings.public_base_url}/twilio/whatsapp", form,
                                   x_twilio_signature):
            raise HTTPException(401, "bad signature")
        background.add_task(relay.handle_twilio, form)
        return Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', media_type="application/xml")

    @app.post("/twilio/status", include_in_schema=False)
    async def twilio_status(request: Request, x_twilio_signature: str = Header(default="")):
        form = {k: str(v) for k, v in (await request.form()).items()}
        if not twilio.signature_ok(settings.twilio_auth_token, f"{settings.public_base_url}/twilio/status", form,
                                   x_twilio_signature):
            raise HTTPException(401, "bad signature")
        relay.log("status", transport="twilio", message_id=form.get("MessageSid"), status=form.get("MessageStatus"),
                  to=twilio.bare(form.get("To", "")), errors=form.get("ErrorCode"))
        return {"ok": True}

    @app.get("/media/{name}", include_in_schema=False)
    def media(name: str):
        path = relay.media / name
        if not (name.endswith(".ogg") and path.parent == relay.media and path.is_file()):
            raise HTTPException(404, "not found")
        return FileResponse(path, media_type="audio/ogg")

    sub = FastAPI(
        root_path_in_servers=False,
        servers=[{"url": f"{settings.public_base_url}/relay"}],
        title="Coverage WhatsApp relay (inbox + Gnani voice)",
        version="1.0",
        description="Plumbing, no decisions. GET /v1/inbox returns Telegram/WhatsApp messages from the policyholder, with "
                    "voice notes already transcribed by Gnani. POST /v1/send sends a reply as a Gnani voice note plus text. "
                    "POST /v1/speak only makes the voice note and returns its public URL. Authenticate with x-api-key.",
    )

    def auth(x_api_key: str = Header(default="")) -> None:
        if x_api_key != settings.api_key:
            raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Missing or invalid x-api-key"})

    @sub.get("/v1/inbox", dependencies=[Depends(auth)])
    def inbox(status: str = Query("new", description="new, done or all")):
        items = sorted(store.items(NS_INBOX).values(), key=lambda i: i["received_at"])
        return {"messages": [i for i in items if status == "all" or i["status"] == status]}

    @sub.post("/v1/inbox/{message_id}/ack", dependencies=[Depends(auth)])
    def ack(message_id: str):
        item = store.get(NS_INBOX, message_id)
        if not item:
            raise HTTPException(404, {"code": "NOT_FOUND", "message": f"No message {message_id}"})
        item["status"] = "done"
        store.put(NS_INBOX, message_id, item)
        return item

    @sub.post("/v1/speak", dependencies=[Depends(auth)])
    async def speak(body: SpeakRequest):
        try:
            url = await relay.speak_to_file(body.text, body.language)
        except GnaniError as exc:
            raise HTTPException(502, {"code": "GNANI_TTS_FAILED", "status": exc.status, "detail": exc.detail}) from None
        return {"audio_url": url, "mime_type": "audio/ogg; codecs=opus", "language": body.language,
                "send_with": "POST /v1/send, or a WhatsApp connector media message with media_url=audio_url"}

    @sub.post("/v1/send", dependencies=[Depends(auth)])
    async def send(body: SendRequest):
        """Send a WhatsApp reply to the policyholder: a Gnani voice note (unless voice=false) and the same text."""
        return await relay.send(body)

    app.mount("/relay", sub)
    return relay
