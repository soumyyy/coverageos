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
                agenticorg_base_url="https://agenticorg.test", agenticorg_api_key="ao_sk_x", agenticorg_agent_id="A1")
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
