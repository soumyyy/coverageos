import hashlib
import hmac
import json
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from railsmock.main import create_app
from tests.conftest import ADMIN, API

SECRET = "app-secret"
OGG = b"OggS fake opus audio"


class Fakes:
    """Stands in for Meta Graph, Gnani and AgenticOrg."""

    def __init__(self):
        self.calls: list[httpx.Request] = []
        self.stt_text = "haan, sahi hai"
        self.stt_status = 200

    def handler(self, req: httpx.Request) -> httpx.Response:
        self.calls.append(req)
        url = str(req.url)
        if url == "https://graph.facebook.com/v21.0/MEDIA1":
            return httpx.Response(200, json={"url": "https://lookaside.example/MEDIA1", "mime_type": "audio/ogg; codecs=opus"})
        if url == "https://lookaside.example/MEDIA1":
            return httpx.Response(200, content=OGG)
        if url == "https://api.vachana.ai/stt/v3":
            if self.stt_status != 200:
                return httpx.Response(self.stt_status, json={"success": False, "error": {"type": "BAD_AUDIO"}})
            return httpx.Response(200, json={"success": True, "transcript": self.stt_text, "request_id": "r1", "model": "prisma"})
        if url == "https://api.vachana.ai/api/v1/tts/inference":
            return httpx.Response(200, content=b"OggS" + b"\x00" * 100)
        if url.startswith("https://api.telegram.org/botTG/getFile"):
            return httpx.Response(200, json={"ok": True, "result": {"file_path": "voice/file_1.oga"}})
        if url == "https://api.telegram.org/file/botTG/voice/file_1.oga":
            return httpx.Response(200, content=OGG)
        if url.startswith("https://api.telegram.org/botTG/send"):
            return httpx.Response(200, json={"ok": True, "result": {"message_id": len(self.calls)}})
        if url.startswith("https://api.telegram.org/botTG/setWebhook"):
            return httpx.Response(200, json={"ok": True, "result": True})
        if url == "https://api.twilio.com/media/ME1":
            return httpx.Response(200, content=OGG, headers={"content-type": "audio/ogg"})
        if url.startswith("https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json"):
            return httpx.Response(201, json={"sid": f"SM{len(self.calls)}", "status": "queued"})
        if url.startswith("https://agenticorg.test/api/v1/agents/"):
            return httpx.Response(200, json={"status": "completed"})
        return httpx.Response(404)


@pytest.fixture
def fakes():
    return Fakes()


@pytest.fixture
def relay_client(settings, fakes, tmp_path):
    s = replace(settings, whatsapp_app_secret=SECRET, whatsapp_verify_token="vt", whatsapp_access_token="wa",
                gnani_api_key="gk", media_dir=str(tmp_path / "media"), policyholder_phone="919811111111",
                agenticorg_base_url="https://agenticorg.test", agenticorg_api_key="ao_sk_x", agenticorg_agent_id="A1",
                twilio_account_sid="ACtest", twilio_auth_token="tw-token", twilio_whatsapp_from="+14155238886",
                send_provider="twilio", twilio_status_callback=True)
    http = httpx.AsyncClient(transport=httpx.MockTransport(fakes.handler))
    return TestClient(create_app(s, http=http))


def post_webhook(client, payload, secret=SECRET):
    body = json.dumps(payload).encode()
    sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return client.post("/whatsapp/webhook", content=body, headers={"x-hub-signature-256": sig, "content-type": "application/json"})


def message(msg: dict, sender="919811111111") -> dict:
    return {"object": "whatsapp_business_account", "entry": [{"changes": [{"field": "messages", "value": {
        "contacts": [{"wa_id": sender, "profile": {"name": "Kamla"}}],
        "messages": [{"from": sender, "timestamp": "1790000000", **msg}]}}]}]}


def test_verify_handshake(relay_client):
    ok = relay_client.get("/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "vt", "hub.challenge": "42"})
    assert ok.status_code == 200 and ok.text == "42"
    assert relay_client.get("/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "no", "hub.challenge": "42"}).status_code == 403


def test_bad_signature_rejected(relay_client):
    assert post_webhook(relay_client, message({"id": "m0", "type": "text", "text": {"body": "hi"}}), secret="wrong").status_code == 401


def test_voice_note_is_transcribed_stored_and_triggers_agent(relay_client, fakes):
    assert post_webhook(relay_client, message({"id": "m1", "type": "audio", "audio": {"id": "MEDIA1"}})).status_code == 200
    inbox = relay_client.get("/relay/v1/inbox", headers=API).json()["messages"]
    assert inbox[0]["transcript"] == "haan, sahi hai" and inbox[0]["is_policyholder"] is True
    stt = next(c for c in fakes.calls if c.url.path == "/stt/v3")
    assert stt.headers["X-API-Key-ID"] == "gk" and b"OggS" in stt.content
    run = next(c for c in fakes.calls if "agenticorg" in str(c.url))
    sent = json.loads(run.content)
    assert run.url.path == "/api/v1/agents/A1/run" and run.headers["Authorization"] == "Bearer ao_sk_x"
    assert sent["inputs"]["transcript"] == "haan, sahi hai" and "voice note from the policyholder" in sent["inputs"]["task"]


def test_duplicate_delivery_processed_once(relay_client, fakes):
    payload = message({"id": "m2", "type": "text", "text": {"body": "nahi"}})
    post_webhook(relay_client, payload)
    post_webhook(relay_client, payload)
    assert sum(1 for c in fakes.calls if "agenticorg" in str(c.url)) == 1


def test_unknown_sender_flagged(relay_client):
    post_webhook(relay_client, message({"id": "m3", "type": "text", "text": {"body": "haan kar do"}}, sender="919822222222"))
    item = relay_client.get("/relay/v1/inbox", headers=API).json()["messages"][0]
    assert item["is_policyholder"] is False


def test_stt_failure_recorded_not_dropped(relay_client, fakes):
    fakes.stt_status = 400
    post_webhook(relay_client, message({"id": "m4", "type": "audio", "audio": {"id": "MEDIA1"}}))
    item = relay_client.get("/relay/v1/inbox", headers=API).json()["messages"][0]
    assert item["transcript"] is None and "could not be transcribed" in item["error"]


def test_ack_moves_message_out_of_new(relay_client):
    post_webhook(relay_client, message({"id": "m5", "type": "text", "text": {"body": "haan"}}))
    relay_client.post("/relay/v1/inbox/m5/ack", headers=API)
    assert relay_client.get("/relay/v1/inbox", headers=API).json()["messages"] == []
    assert len(relay_client.get("/relay/v1/inbox", headers=API, params={"status": "all"}).json()["messages"]) == 1


def test_speak_returns_public_ogg_url(relay_client, settings):
    r = relay_client.post("/relay/v1/speak", headers=API, json={"text": "Namaste Kamla ji", "language": "hi-IN"}).json()
    assert r["audio_url"].startswith(f"{settings.public_base_url}/media/") and r["audio_url"].endswith(".ogg")
    name = r["audio_url"].rsplit("/", 1)[1]
    audio = relay_client.get(f"/media/{name}")
    assert audio.status_code == 200 and audio.content.startswith(b"OggS")
    assert relay_client.get("/media/..%2Fsecret.ogg").status_code == 404


def test_events_log(relay_client):
    post_webhook(relay_client, message({"id": "m6", "type": "text", "text": {"body": "haan"}}))
    kinds = [e["kind"] for e in relay_client.get("/_mock/events", headers=ADMIN).json()["events"]]
    assert kinds == ["inbound", "agent_triggered"]


def post_twilio(client, settings, form, path="/twilio/whatsapp", token="tw-token"):
    from railsmock.twilio import signature_ok  # noqa: F401  (same algorithm Twilio uses)
    import base64
    url = f"{settings.public_base_url}{path}"
    payload = url + "".join(k + form[k] for k in sorted(form))
    sig = base64.b64encode(hmac.new(token.encode(), payload.encode(), hashlib.sha1).digest()).decode()
    return client.post(path, data=form, headers={"x-twilio-signature": sig})


def test_twilio_voice_note_transcribed_into_same_inbox(relay_client, fakes, settings):
    form = {"MessageSid": "SM100", "From": "whatsapp:+919811111111", "To": "whatsapp:+14155238886", "Body": "",
            "NumMedia": "1", "MediaContentType0": "audio/ogg", "MediaUrl0": "https://api.twilio.com/media/ME1",
            "ProfileName": "Kamla"}
    r = post_twilio(relay_client, settings, form)
    assert r.status_code == 200 and "<Response>" in r.text
    item = relay_client.get("/relay/v1/inbox", headers=API).json()["messages"][0]
    assert item["transport"] == "twilio" and item["is_policyholder"] is True and item["transcript"] == "haan, sahi hai"
    media = next(c for c in fakes.calls if str(c.url) == "https://api.twilio.com/media/ME1")
    assert media.headers["Authorization"].startswith("Basic ")
    post_twilio(relay_client, settings, form)   # Twilio retry: processed once
    assert sum(1 for c in fakes.calls if "agenticorg" in str(c.url)) == 1


def test_twilio_bad_signature_rejected(relay_client, settings):
    form = {"MessageSid": "SM101", "From": "whatsapp:+919811111111", "Body": "haan", "NumMedia": "0"}
    assert post_twilio(relay_client, settings, form, token="wrong").status_code == 401


def test_send_voice_and_text_via_twilio(relay_client, fakes, settings):
    r = relay_client.post("/relay/v1/send", headers=API, json={"text": "Namaste Kamla ji", "language": "hi-IN"}).json()
    assert r["provider"] == "twilio" and r["delivered_to_provider"] is True and r["to"] == "919811111111"
    sends = [c for c in fakes.calls if "Messages.json" in str(c.url)]
    assert len(sends) == 2
    voice, text = (dict(x.split("=", 1) for x in c.content.decode().split("&")) for c in sends)
    assert "MediaUrl" in voice and "Body" not in voice and voice["To"] == "whatsapp%3A%2B919811111111"
    assert "Body" in text and "StatusCallback" in text


def test_twilio_status_logged(relay_client, settings):
    form = {"MessageSid": "SM5", "MessageStatus": "delivered", "To": "whatsapp:+919811111111"}
    assert post_twilio(relay_client, settings, form, path="/twilio/status").status_code == 200
    events = relay_client.get("/_mock/events", headers=ADMIN).json()["events"]
    assert events[-1]["kind"] == "status" and events[-1]["status"] == "delivered"


@pytest.fixture
def tg_client(settings, fakes, tmp_path):
    s = replace(settings, gnani_api_key="gk", media_dir=str(tmp_path / "media"), send_provider="telegram",
                telegram_bot_token="TG", telegram_webhook_secret="tg-secret", telegram_policyholder_chat_id="555")
    return TestClient(create_app(s, http=httpx.AsyncClient(transport=httpx.MockTransport(fakes.handler))))


def tg_update(update_id, chat_id=555, **msg):
    return {"update_id": update_id, "message": {"message_id": update_id, "date": 1790000000,
                                                "chat": {"id": chat_id}, "from": {"first_name": "Kamla"}, **msg}}


def test_telegram_voice_note_transcribed_and_deduped(tg_client, fakes):
    hdr = {"x-telegram-bot-api-secret-token": "tg-secret"}
    upd = tg_update(1, voice={"file_id": "F1", "mime_type": "audio/ogg"})
    assert tg_client.post("/telegram/webhook", json=upd, headers=hdr).status_code == 200
    tg_client.post("/telegram/webhook", json=upd, headers=hdr)
    items = tg_client.get("/relay/v1/inbox", headers=API).json()["messages"]
    assert len(items) == 1 and items[0]["transport"] == "telegram"
    assert items[0]["is_policyholder"] is True and items[0]["transcript"] == "haan, sahi hai"


def test_telegram_other_chat_not_policyholder_and_bad_secret(tg_client):
    hdr = {"x-telegram-bot-api-secret-token": "tg-secret"}
    tg_client.post("/telegram/webhook", json=tg_update(2, chat_id=999, text="haan kar do"), headers=hdr)
    assert tg_client.get("/relay/v1/inbox", headers=API).json()["messages"][0]["is_policyholder"] is False
    assert tg_client.post("/telegram/webhook", json=tg_update(3, text="x"),
                          headers={"x-telegram-bot-api-secret-token": "nope"}).status_code == 401


def test_send_via_telegram_voice_then_text(tg_client, fakes):
    r = tg_client.post("/relay/v1/send", headers=API, json={"text": "Namaste Kamla ji"}).json()
    assert r["provider"] == "telegram" and r["to"] == "555" and r["delivered_to_provider"] is True
    calls = [c.url.path for c in fakes.calls if "api.telegram.org" in str(c.url)]
    assert calls == ["/botTG/sendVoice", "/botTG/sendMessage"]


def test_register_webhook(tg_client, fakes):
    assert tg_client.post("/_mock/telegram/register", headers=ADMIN).json()["ok"] is True
    call = next(c for c in fakes.calls if c.url.path.endswith("/setWebhook"))
    body = json.loads(call.content)
    assert body["url"].endswith("/telegram/webhook") and body["secret_token"] == "tg-secret"
