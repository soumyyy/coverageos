import json

import pytest
from fastapi.testclient import TestClient

from app.contracts.verification import VerificationTask
from app.main import app
from app.verification import router as router_module
from app.verification.gnani import VoiceProviderError

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_channel(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "fake")
    monkeypatch.setenv("VOICE_FAKE_SCENARIO", "confirmed_hi")
    monkeypatch.delenv("VOICE_DEV_CORS", raising=False)
    monkeypatch.setenv("GNANI_API_KEY", "sentinel-secret-key-should-never-leak")
    yield


def _request_body(**overrides):
    body = {
        "household_id": "hh_FIXTURE_A", "recommendation_id": "rec_FIXTURE_A", "candidate_id": "cand_FIXTURE_MIG",
        "purpose": "household_confirmation", "callee_member_token": "MEMBER_01", "language": "hi-IN",
    }
    body.update(overrides)
    return body


def test_fake_channel_completes_immediately():
    resp = client.post("/api/verifications", json=_request_body())
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "completed"
    assert data["outcome"] == "confirmed"
    assert data["simulated_counterparty"] is True
    assert data["channel"] == "fake"
    VerificationTask.model_validate(data)


def test_fake_channel_declined_scenario(monkeypatch):
    monkeypatch.setenv("VOICE_FAKE_SCENARIO", "declined_hi")
    resp = client.post("/api/verifications", json=_request_body())
    assert resp.json()["outcome"] == "declined"


def test_get_verification_returns_record_with_script_and_masked_lines():
    created = client.post("/api/verifications", json=_request_body()).json()
    resp = client.get(f"/api/verifications/{created['verification_id']}")
    assert resp.status_code == 200
    body = resp.json()
    assert body["task"]["verification_id"] == created["verification_id"]
    assert body["record"]["script"] == created["script"]
    assert "lines" in body["record"]


def test_get_unknown_verification_returns_404_envelope():
    resp = client.get("/api/verifications/ver_does_not_exist")
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "VERIFICATION_NOT_FOUND"


def test_in_person_creates_user_input_evidence():
    created = client.post("/api/verifications", json=_request_body()).json()
    resp = client.post(
        f"/api/verifications/{created['verification_id']}/in-person",
        json={"confirmed_by_member_token": "MEMBER_03"},
    )
    assert resp.status_code == 200
    ev = resp.json()
    assert ev["source_type"] == "user_input"
    assert ev["method"] == "human_entry"
    assert ev["confidence"] == 1.0


def test_in_person_unknown_verification_404():
    resp = client.post("/api/verifications/ver_does_not_exist/in-person", json={"confirmed_by_member_token": "MEMBER_03"})
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "VERIFICATION_NOT_FOUND"


def test_no_key_leakage_in_rest_responses():
    key = "sentinel-secret-key-should-never-leak"
    resp = client.post("/api/verifications", json=_request_body())
    assert key not in resp.text
    created = resp.json()
    resp2 = client.get(f"/api/verifications/{created['verification_id']}")
    assert key not in resp2.text


# --- WebSocket bridge -------------------------------------------------------

TINY_WAV = b"RIFF" + (44).to_bytes(4, "little") + b"WAVEfmt " + b"\x00" * 32


class FakeBridgeTTS:
    def __init__(self):
        self.calls: list[tuple[str, str]] = []

    async def synth(self, text: str, lang: str):
        self.calls.append((text, lang))
        return TINY_WAV, 0.01


class FakeBridgeSTT:
    """Emits one speech_start then one final transcript per feed() call, from a queue."""

    def __init__(self, transcripts: list[str]):
        self._transcripts = list(transcripts)
        self._events: list[dict] = []
        self.fed_bytes = 0

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def feed(self, pcm: bytes) -> None:
        self.fed_bytes += len(pcm)
        if not self._events and self._transcripts:
            text = self._transcripts.pop(0)
            self._events = [{"type": "speech_start"}, {"type": "transcript", "text": text, "is_final": True, "audio_duration_ms": 500}]

    async def next_event(self, timeout_s: float) -> dict | None:
        if self._events:
            return self._events.pop(0)
        return None


def _install_fakes(monkeypatch, transcripts: list[str]):
    tts = FakeBridgeTTS()
    stt = FakeBridgeSTT(transcripts)
    monkeypatch.setattr(router_module, "tts_factory", lambda api_key: tts)
    monkeypatch.setattr(router_module, "stt_factory", lambda api_key, lang: stt)
    return tts, stt


def test_websocket_happy_path_message_order_and_echo_guard(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    _install_fakes(monkeypatch, ["haan", "haan sahi hai"])

    created = client.post("/api/verifications", json=_request_body()).json()
    assert created["status"] == "pending"
    vid = created["verification_id"]

    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        # Echo guard: a mic frame sent before the server says "listening" must be ignored.
        ws.send_bytes(b"\x00" * 100)

        msg1 = ws.receive_json()
        assert msg1["type"] == "play" and msg1["turn"] == 1
        ws.receive_bytes()  # the WAV
        ws.send_json({"type": "played", "turn": 1})

        msg2 = ws.receive_json()
        assert msg2["type"] == "listening" and msg2["turn"] == 1
        ws.send_bytes(b"\x00" * 1024)
        msg3 = ws.receive_json()
        assert msg3["type"] == "heard" and msg3["text"] == "haan"

        msg4 = ws.receive_json()
        assert msg4["type"] == "play" and msg4["turn"] == 2
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 2})

        msg5 = ws.receive_json()
        assert msg5["type"] == "listening" and msg5["turn"] == 2
        ws.send_bytes(b"\x00" * 1024)
        msg6 = ws.receive_json()
        assert msg6["type"] == "heard" and msg6["text"] == "haan sahi hai"

        msg7 = ws.receive_json()
        assert msg7["type"] == "done"
        assert msg7["outcome"] == "confirmed"

    final = client.get(f"/api/verifications/{vid}").json()
    assert final["task"]["status"] == "completed"
    assert final["task"]["outcome"] == "confirmed"


def test_websocket_stt_provider_error_marks_task_failed(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")

    class RaisingSTT:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def feed(self, pcm: bytes) -> None:
            raise VoiceProviderError(500, "STT_UPSTREAM_ERROR")

        async def next_event(self, timeout_s: float):
            return None

    tts = FakeBridgeTTS()
    monkeypatch.setattr(router_module, "tts_factory", lambda api_key: tts)
    monkeypatch.setattr(router_module, "stt_factory", lambda api_key, lang: RaisingSTT())

    created = client.post("/api/verifications", json=_request_body()).json()
    vid = created["verification_id"]

    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        ws.receive_json()  # play
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 1})
        ws.receive_json()  # listening
        ws.send_bytes(b"\x00" * 1024)
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "STT_UPSTREAM_ERROR"

    final = client.get(f"/api/verifications/{vid}").json()
    assert final["task"]["status"] == "failed"


def test_websocket_no_key_leakage(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    _install_fakes(monkeypatch, ["haan", "haan sahi hai"])
    created = client.post("/api/verifications", json=_request_body()).json()
    vid = created["verification_id"]
    key = "sentinel-secret-key-should-never-leak"
    seen: list[str] = []

    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        seen.append(json.dumps(ws.receive_json()))  # play, turn 1
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 1})
        seen.append(json.dumps(ws.receive_json()))  # listening, turn 1
        ws.send_bytes(b"\x00" * 1024)
        seen.append(json.dumps(ws.receive_json()))  # heard, turn 1
        seen.append(json.dumps(ws.receive_json()))  # play, turn 2
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 2})
        seen.append(json.dumps(ws.receive_json()))  # listening, turn 2
        ws.send_bytes(b"\x00" * 1024)
        seen.append(json.dumps(ws.receive_json()))  # heard, turn 2
        seen.append(json.dumps(ws.receive_json()))  # done

    assert not any(key in s for s in seen)


# --- bridge robustness ------------------------------------------------------

def test_websocket_disconnect_mid_listen_fails_the_task_promptly(monkeypatch):
    import time

    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    _install_fakes(monkeypatch, ["haan", "haan sahi hai"])
    vid = client.post("/api/verifications", json=_request_body()).json()["verification_id"]

    started = time.monotonic()
    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        ws.receive_json()  # play
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 1})
        assert ws.receive_json()["type"] == "listening"
        # the browser goes away while the server is waiting for the answer (no mic frames sent)
    elapsed = time.monotonic() - started

    assert elapsed < 3.0, "the session waited out the 10 s no-speech timeout instead of noticing the disconnect"
    assert client.get(f"/api/verifications/{vid}").json()["task"]["status"] == "failed"


def test_websocket_rejects_a_second_connection_for_the_same_verification(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    _install_fakes(monkeypatch, ["haan", "haan sahi hai"])
    vid = client.post("/api/verifications", json=_request_body()).json()["verification_id"]

    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        ws.receive_json()
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 1})
        ws.receive_json()
        ws.send_bytes(b"\x00" * 1024)
        ws.receive_json()  # heard
        ws.receive_json()  # play turn 2
        ws.receive_bytes()
        ws.send_json({"type": "played", "turn": 2})
        ws.receive_json()
        ws.send_bytes(b"\x00" * 1024)
        ws.receive_json()  # heard
        assert ws.receive_json()["type"] == "done"

    with client.websocket_connect(f"/ws/verifications/{vid}/session") as again:
        msg = again.receive_json()
    assert msg == {"type": "error", "code": "SESSION_ALREADY_STARTED"}
    assert client.get(f"/api/verifications/{vid}").json()["task"]["status"] == "completed"


def test_websocket_task_is_calling_while_the_session_runs(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    _install_fakes(monkeypatch, ["haan", "haan sahi hai"])
    vid = client.post("/api/verifications", json=_request_body()).json()["verification_id"]
    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        ws.receive_json()
        assert client.get(f"/api/verifications/{vid}").json()["task"]["status"] == "calling"


def test_websocket_playback_timeout_fails_the_task(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    monkeypatch.setattr(router_module, "PLAYED_TIMEOUT_S", 0.2)
    _install_fakes(monkeypatch, ["haan"])
    vid = client.post("/api/verifications", json=_request_body()).json()["verification_id"]
    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        ws.receive_json()  # play
        ws.receive_bytes()
        # the browser never sends "played"
        err = ws.receive_json()
    assert err == {"type": "error", "code": "PLAYBACK_TIMEOUT"}
    assert client.get(f"/api/verifications/{vid}").json()["task"]["status"] == "failed"


def test_malformed_client_message_does_not_hang_the_session(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    _install_fakes(monkeypatch, ["haan", "haan sahi hai"])
    vid = client.post("/api/verifications", json=_request_body()).json()["verification_id"]
    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        ws.receive_json()
        ws.receive_bytes()
        ws.send_text("this is not json")
        ws.send_text("[1, 2, 3]")
        ws.send_json({"type": "played", "turn": 1})
        assert ws.receive_json()["type"] == "listening"


def test_stale_mic_audio_from_the_previous_turn_is_not_fed_to_the_next_listen():
    import asyncio

    class RecordingSTT:
        def __init__(self):
            self.fed: list[bytes] = []
            self._events: list[dict] = []

        async def feed(self, pcm: bytes) -> None:
            self.fed.append(pcm)
            self._events = [{"type": "transcript", "text": "haan", "is_final": True, "audio_duration_ms": 100}]

        async def next_event(self, timeout_s: float):
            return self._events.pop(0) if self._events else None

    class StubWS:
        async def send_json(self, data):
            pass

    async def run():
        bridge = router_module._WSBridge(StubWS())
        bridge._mic.put_nowait(b"STALE-1")
        bridge._mic.put_nowait(b"STALE-2")
        stt = RecordingSTT()
        listener = router_module.BrowserListener(bridge, stt, router_module._Turn(), router_module._masker)

        async def fresh_frame():
            await asyncio.sleep(0.05)
            bridge._mic.put_nowait(b"FRESH")

        pusher = asyncio.create_task(fresh_frame())
        lines = await listener.listen(no_speech_timeout_s=2.0, final_timeout_s=2.0)
        await pusher
        return stt.fed, lines

    fed, lines = asyncio.run(run())
    assert fed == [b"FRESH"]
    assert [l.text for l in lines] == ["haan"]


def test_websocket_without_a_gnani_key_fails_fast_with_a_clear_code(monkeypatch):
    monkeypatch.setenv("VOICE_CHANNEL", "gnani_browser_session")
    monkeypatch.delenv("GNANI_API_KEY", raising=False)
    vid = client.post("/api/verifications", json=_request_body()).json()["verification_id"]
    with client.websocket_connect(f"/ws/verifications/{vid}/session") as ws:
        assert ws.receive_json() == {"type": "error", "code": "VOICE_NOT_CONFIGURED"}
    assert client.get(f"/api/verifications/{vid}").json()["task"]["status"] == "failed"
