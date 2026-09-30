"""Capability 2 (new): verified spoken consent, which Gnani does not offer today. The agent sends the transcript
Gnani produced for the answer (and for the read-back); fixed word rules, not a language model, return YES, NO,
UNCLEAR, NO_ANSWER or NEEDS_READBACK, with the exact words heard and a masked evidence record.
Word lists and normalisation follow services/core/app/verification/classify.py, extended with question,
condition and sensitive-data markers."""
import re
import unicodedata
from datetime import datetime, timezone
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from railsmock import scenarios
from railsmock.config import Settings
from railsmock.store import Store

NS_EVIDENCE = "consent_evidence"
_STRIP_CHARS = ",.?!।\"'"

YES = (("haan",), ("haa",), ("han",), ("ji", "haan"), ("theek", "hai"), ("thik", "hai"), ("sahi", "hai"),
       ("manzoor",), ("kar", "do"), ("हाँ",), ("हां",), ("जी", "हाँ"), ("ठीक", "है"), ("सही", "है"), ("मंज़ूर",),
       ("कर", "दो"), ("yes",), ("okay",), ("ok",), ("agree",), ("approve",), ("approved",))
NO = (("nahi",), ("nahin",), ("na",), ("mat", "karo"), ("ruko",), ("नहीं",), ("ना",), ("मत", "करो"), ("रुको",),
      ("no",), ("don't",), ("dont",), ("stop",), ("cancel",))
QUESTION = (("kitna",), ("kitni",), ("kitne",), ("kya",), ("kyun",), ("kyon",), ("kaise",), ("kab",), ("kaun",),
            ("कितना",), ("कितनी",), ("क्या",), ("क्यों",), ("कैसे",), ("कब",), ("कौन",),
            ("what",), ("why",), ("how",), ("when",), ("who",), ("which",))
CONDITION = (("lekin",), ("magar",), ("agar",), ("baad", "mein"), ("agle",), ("sirf",), ("लेकिन",), ("मगर",),
             ("अगर",), ("बाद", "में"), ("अगले",), ("but",), ("if",), ("only",), ("unless",), ("later",), ("next",))
SENSITIVE = (("otp",), ("cvv",), ("upi", "pin"), ("card", "number"), ("account", "number"), ("password",),
             ("ओटीपी",))


def _normalise(text: str) -> str:
    text = text.replace("’", "'")
    nfd = unicodedata.normalize("NFD", text).replace("़", "").replace("ँ", "ं")
    return unicodedata.normalize("NFC", nfd.lower())


def _tokens(text: str) -> list[str]:
    return [t for t in (raw.strip(_STRIP_CHARS) for raw in _normalise(text).split()) if t]


def _phrases(table) -> dict[int, set[tuple[str, ...]]]:
    by_len: dict[int, set[tuple[str, ...]]] = {}
    for phrase in table:
        norm = tuple(_tokens(" ".join(phrase)))
        by_len.setdefault(len(norm), set()).add(norm)
    return by_len


_YES, _NO, _Q, _COND, _SENS = (_phrases(t) for t in (YES, NO, QUESTION, CONDITION, SENSITIVE))


def _has(tokens: list[str], by_len) -> bool:
    return any(tuple(tokens[i:i + n]) in phrases
               for n, phrases in by_len.items() for i in range(len(tokens) - n + 1))


Turn = Literal["yes", "no", "unclear", "silent"]


def classify(text: str | None) -> tuple[Turn, str]:
    """One utterance -> (turn, reason_code)."""
    tokens = _tokens(text or "")
    if not tokens:
        return "silent", "NO_SPEECH"
    if _has(tokens, _SENS):
        return "unclear", "SENSITIVE_DATA_MENTIONED"
    yes, no = _has(tokens, _YES), _has(tokens, _NO)
    question = "?" in (text or "") or _has(tokens, _Q)
    if yes and no:
        return "unclear", "MIXED_YES_AND_NO"
    if no:
        return "no", "CLEAR_NO"
    if yes and question:
        return "unclear", "QUESTION_ASKED"
    if yes and _has(tokens, _COND):
        return "unclear", "CONDITIONAL_ANSWER"
    if yes:
        return "yes", "CLEAR_YES"
    return "unclear", "QUESTION_ASKED" if question else "NOT_UNDERSTOOD"


def mask(text: str | None) -> str:
    return re.sub(r"\d{4,}", lambda m: "•" * len(m.group()), text or "")


class VerifyRequest(BaseModel):
    approval_ref: str = Field(description="What is being approved, e.g. the quote_ref")
    terms_hash: str = Field(description="terms_hash of the terms that were read out")
    question_text: str = Field(description="The exact question that was spoken")
    language: str = "hi-IN"
    speaker_role: Literal["policyholder", "helper", "other"] = "policyholder"
    answer_text: str | None = Field(default=None, description="Gnani transcript of the answer; empty if silent")
    readback_text: str | None = Field(default=None, description="Gnani transcript of the answer to the read-back question")
    channel: str = "whatsapp_voice_note"


def decide(req: VerifyRequest) -> dict:
    if req.speaker_role != "policyholder":
        return {"decision": "UNCLEAR", "reason_code": "NOT_POLICYHOLDER",
                "rule": "Only the policyholder's own answer can approve; a helper's answer is recorded but approves nothing."}
    turn, reason = classify(req.answer_text)
    if turn == "silent":
        return {"decision": "NO_ANSWER", "reason_code": reason, "rule": "Silence is never a yes."}
    if turn == "unclear":
        return {"decision": "UNCLEAR", "reason_code": reason,
                "rule": "A yes with a question, condition, mixed answer or sensitive data is not a yes."}
    if turn == "no":
        return {"decision": "NO", "reason_code": reason, "rule": "A clear no declines; no read-back needed."}
    if req.readback_text is None:
        return {"decision": "NEEDS_READBACK", "reason_code": "READBACK_REQUIRED",
                "rule": "A yes counts only after the read-back is confirmed. Ask: 'You said yes. Is that correct?'"}
    rb, rb_reason = classify(req.readback_text)
    if rb == "yes":
        return {"decision": "YES", "reason_code": "CONFIRMED_BY_READBACK", "rule": "Clear yes, confirmed by read-back."}
    return {"decision": "UNCLEAR", "reason_code": "READBACK_" + ("DISAGREES" if rb == "no" else rb_reason),
            "rule": "The read-back must confirm the same yes."}


def build(settings: Settings, store: Store) -> FastAPI:
    app = FastAPI(
        root_path_in_servers=False,
        servers=[{"url": f"{settings.public_base_url}/gnani"}],
        title="Gnani verified consent (mock, new capability)",
        version="1.0",
        description="Capability 2 for the Coverage agent. Partner: Gnani. Turns Gnani transcripts of a spoken "
                    "answer into an attributable YES/NO/UNCLEAR decision without a language model. "
                    "Authenticate with the x-api-key header.",
    )

    def auth(x_api_key: str = Header(default="")) -> None:
        if x_api_key != settings.api_key:
            raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Missing or invalid x-api-key"})

    @app.post("/v1/consent/verify", dependencies=[Depends(auth)])
    async def verify(body: VerifyRequest, request: Request):
        name = scenarios.take(store, "gnani.consent", request)
        if (r := await scenarios.infra_failure(name, settings)) is not None:
            return r
        result = decide(body)
        evidence_id = f"ev_consent_{store.next_seq('consent'):06d}"
        record = {
            "evidence_id": evidence_id, **result,
            "approval_ref": body.approval_ref, "terms_hash": body.terms_hash,
            "question_text": body.question_text, "language": body.language, "speaker_role": body.speaker_role,
            "channel": body.channel,
            "heard_masked": mask(body.answer_text), "readback_heard_masked": mask(body.readback_text),
            "decided_by": "fixed word rules (no language model)",
            "recorded_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        }
        store.put(NS_EVIDENCE, evidence_id, record)
        return record

    @app.get("/v1/consent/{evidence_id}", dependencies=[Depends(auth)])
    def get_evidence(evidence_id: str):
        record = store.get(NS_EVIDENCE, evidence_id)
        if not record:
            raise HTTPException(404, {"code": "EVIDENCE_NOT_FOUND", "message": f"No evidence {evidence_id}"})
        return record

    return app
