"""Deterministic yes/no classifier for household voice confirmation. No LLM."""
import unicodedata
from typing import Literal

from app.verification.models import TranscriptLine

Turn = Literal["yes", "no", "unclear", "silent"]
Outcome = Literal["confirmed", "declined", "unclear", "no_answer"]

_STRIP_CHARS = ",.?!।\""

# Word lists per spec §5. Devanagari entries are written with nukta / chandrabindu
# as a human would type them; _normalize collapses the encoding variants before
# matching, so हाँ and हां (and ज़ूर / जूर) reach the same normalized token.
YES_PHRASES: tuple[tuple[str, ...], ...] = (
    ("haan",), ("haa",), ("ji", "haan"), ("theek", "hai"), ("sahi", "hai"), ("manzoor",),
    ("हाँ",), ("हां",), ("जी", "हाँ"), ("ठीक", "है"), ("सही", "है"), ("मंज़ूर",),
    ("yes",), ("okay",), ("ok",), ("agree",),
)

NO_PHRASES: tuple[tuple[str, ...], ...] = (
    ("nahi",), ("na",), ("mat", "karo"), ("ruko",),
    ("नहीं",), ("ना",), ("मत", "करो"), ("रुको",),
    ("no",), ("don't",), ("stop",),
)


def _normalize(text: str) -> str:
    text = text.replace("’", "'")
    nfd = unicodedata.normalize("NFD", text)
    nfd = nfd.replace("़", "")       # drop nukta
    nfd = nfd.replace("ँ", "ं")  # chandrabindu -> anusvara
    return unicodedata.normalize("NFC", nfd.lower())


def _tokenize(text: str) -> list[str]:
    tokens = []
    for raw in _normalize(text).split():
        tok = raw.strip(_STRIP_CHARS)
        if tok:
            tokens.append(tok)
    return tokens


def _phrase_set(phrases: tuple[tuple[str, ...], ...]) -> dict[int, set[tuple[str, ...]]]:
    by_len: dict[int, set[tuple[str, ...]]] = {}
    for phrase in phrases:
        norm = tuple(_tokenize(" ".join(phrase)))
        by_len.setdefault(len(norm), set()).add(norm)
    return by_len


_YES_BY_LEN = _phrase_set(YES_PHRASES)
_NO_BY_LEN = _phrase_set(NO_PHRASES)


def _contains_any(tokens: list[str], by_len: dict[int, set[tuple[str, ...]]]) -> bool:
    for n, phrases in by_len.items():
        if n > len(tokens):
            continue
        for i in range(len(tokens) - n + 1):
            if tuple(tokens[i:i + n]) in phrases:
                return True
    return False


def classify_turn(lines: list[TranscriptLine]) -> Turn:
    callee_lines = [ln for ln in lines if ln.speaker == "callee"]
    if not callee_lines:
        return "silent"
    tokens = _tokenize(" ".join(ln.text for ln in callee_lines))
    if not tokens:
        return "silent"
    has_yes = _contains_any(tokens, _YES_BY_LEN)
    has_no = _contains_any(tokens, _NO_BY_LEN)
    if has_yes and has_no:
        return "unclear"
    if has_yes:
        return "yes"
    if has_no:
        return "no"
    return "unclear"


def classify_call(turn1: list[TranscriptLine], turn2: list[TranscriptLine] | None) -> tuple[Outcome, float]:
    t1 = classify_turn(turn1)
    if t1 == "silent":
        return ("no_answer", 0.0)
    if t1 == "unclear":
        return ("unclear", 0.6)
    t2 = classify_turn(turn2) if turn2 is not None else "silent"
    if t1 == "yes":
        return ("confirmed", 0.9) if t2 == "yes" else ("unclear", 0.6)
    return ("declined", 0.9) if t2 == "yes" else ("declined", 0.6)
