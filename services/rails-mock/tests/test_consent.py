import pytest

from railsmock.gnani_consent import classify
from tests.conftest import API

BASE = {"approval_ref": "q_migrate_suraksha_plus", "terms_hash": "sha256:abc",
        "question_text": "Kya aap is badlav ke liye haan kehte hain?"}


@pytest.mark.parametrize("text,turn,reason", [
    ("haan, sahi hai", "yes", "CLEAR_YES"),
    ("हाँ ठीक है", "yes", "CLEAR_YES"),
    ("हां", "yes", "CLEAR_YES"),
    ("nahi, abhi mat karo", "no", "CLEAR_NO"),
    ("Haan theek hai, but premium kitna hai?", "unclear", "QUESTION_ASKED"),
    ("Haan, lekin agle mahine se", "unclear", "CONDITIONAL_ANSWER"),
    ("Nahi... haan theek hai", "unclear", "MIXED_YES_AND_NO"),
    ("haan, OTP bhejun?", "unclear", "SENSITIVE_DATA_MENTIONED"),
    ("", "silent", "NO_SPEECH"),
    ("   ", "silent", "NO_SPEECH"),
    ("mausam accha hai", "unclear", "NOT_UNDERSTOOD"),
    ("aap kaun ho?", "unclear", "QUESTION_ASKED"),
])
def test_classify(text, turn, reason):
    assert classify(text) == (turn, reason)


def verify(client, **kw):
    return client.post("/gnani/v1/consent/verify", headers=API, json={**BASE, **kw}).json()


def test_yes_needs_readback_then_confirms(client):
    assert verify(client, answer_text="haan sahi hai")["decision"] == "NEEDS_READBACK"
    r = verify(client, answer_text="haan sahi hai", readback_text="haan")
    assert r["decision"] == "YES" and r["decided_by"].startswith("fixed word rules")
    stored = client.get(f"/gnani/v1/consent/{r['evidence_id']}", headers=API).json()
    assert stored["reason_code"] == "CONFIRMED_BY_READBACK"


def test_readback_disagreeing_is_unclear(client):
    r = verify(client, answer_text="haan", readback_text="nahi")
    assert r == {**r, "decision": "UNCLEAR", "reason_code": "READBACK_DISAGREES"}


def test_relative_cannot_approve(client):
    r = verify(client, speaker_role="helper", answer_text="Main unki bahu bol rahi hoon, haan kar do", readback_text="haan")
    assert r["decision"] == "UNCLEAR" and r["reason_code"] == "NOT_POLICYHOLDER"


def test_silence_and_no(client):
    assert verify(client, answer_text=None)["decision"] == "NO_ANSWER"
    assert verify(client, answer_text="nahi")["decision"] == "NO"


def test_digits_are_masked_in_evidence(client):
    r = verify(client, answer_text="haan mera number 9876543210 hai")
    assert "9876543210" not in r["heard_masked"]
