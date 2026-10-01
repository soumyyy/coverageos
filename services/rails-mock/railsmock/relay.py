"""WhatsApp relay: plumbing between the real WhatsApp (Meta Cloud API), the real Gnani speech APIs and the agent on
AgenticOrg. It makes no decisions.

Inbound:  Meta webhook -> verify signature -> de-duplicate -> (voice note) download + Gnani speech-to-text
          -> store in the inbox -> trigger the agent run on AgenticOrg (if configured).
Outbound: the agent sends WhatsApp messages with the platform's own WhatsApp connector. For a voice reply it first
          calls POST /relay/v1/speak, which turns text into a Gnani voice note and returns a public audio URL.

Routes: GET/POST /whatsapp/webhook (Meta), GET /media/{id}.ogg (public audio), and the /relay connector
(x-api-key): GET /v1/inbox, POST /v1/inbox/{id}/ack, POST /v1/speak."""
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field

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


class Relay:
    def __init__(self, settings: Settings, store: Store, http: httpx.AsyncClient):
        self.s, self.store, self.http = settings, store, http
        self.gnani = Gnani(settings.gnani_api_key, settings.gnani_voice, http)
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
            try:
                audio, mime = await self.download_media(msg["audio"]["id"])
                stt = await self.gnani.transcribe(audio, mime, self.s.stt_language)
                item.update(transcript=stt["transcript"], stt={k: stt[k] for k in ("request_id", "model", "language")})
            except (httpx.HTTPError, GnaniError, KeyError) as exc:
                item["error"] = f"voice note could not be transcribed: {type(exc).__name__}"
        else:
            item["error"] = f"unsupported message type: {kind}"
        self.store.put(NS_INBOX, msg_id, item)
        self.log("inbound", **{k: item[k] for k in ("message_id", "from", "type", "text", "transcript", "error")})
        await self.trigger_agent(item)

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
        description="Plumbing, no decisions. GET /v1/inbox returns WhatsApp messages from the policyholder, with "
                    "voice notes already transcribed by Gnani. POST /v1/speak turns a reply into a Gnani voice note "
                    "and returns a public audio URL to send with the WhatsApp connector. Authenticate with x-api-key.",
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
            audio = await relay.gnani.speak(body.text, body.language)
        except GnaniError as exc:
            raise HTTPException(502, {"code": "GNANI_TTS_FAILED", "status": exc.status, "detail": exc.detail}) from None
        name = f"{secrets.token_urlsafe(16)}.ogg"
        (relay.media / name).write_bytes(audio)
        relay.log("speak", language=body.language, chars=len(body.text), file=name)
        return {"audio_url": f"{settings.public_base_url}/media/{name}", "mime_type": "audio/ogg; codecs=opus",
                "language": body.language, "bytes": len(audio),
                "send_with": "WhatsApp connector send_media_message with type=audio and media_url=audio_url"}

    app.mount("/relay", sub)
    return relay
