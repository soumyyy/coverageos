"""Deterministic Hindi/English voice scripts built from a Recommendation and Candidate. No LLM."""
import re
from typing import Literal

from app.contracts.decision import Candidate, Recommendation
from app.verification.phrases import (
    ACTION, CONFIRM_BACK, CONFIRM_BACK_HEARD, HELLO, INTRO, MONEY_LINE, PRODUCT_LINE, QUESTION, REASON_HI, RESETS,
    SURVIVES, Lang,
)
from app.verification.words import spoken_rupees

__all__ = ["build_script", "confirm_back_text", "QUESTION", "CONFIRM_BACK"]


_AMOUNT = re.compile(r"₹\s?(\d[\d,]*)(/day)?")
_TERMINATORS = ("।", ".", "?", "!")


def _speak_amounts(text: str, lang: Lang) -> str:
    """Rewrite ₹ figures in upstream text as spoken words, so no digit reaches the TTS."""
    def repl(m: re.Match) -> str:
        words = spoken_rupees(int(m.group(1).replace(",", "")) * 100, lang)
        return words + (" per day" if m.group(2) else "")
    return _AMOUNT.sub(repl, text)


def _sentence(part: str) -> str:
    """One clean sentence: first letter capitalised, closed with a full stop if it has no terminator."""
    part = part.strip()
    if part and part[0].islower():
        part = part[0].upper() + part[1:]
    return part if part.endswith(_TERMINATORS) else part + "."


def _reason_text(reason, lang: Lang) -> str:
    if lang == "hi-IN":
        return REASON_HI.get(reason.code, _speak_amounts(reason.text, lang))
    return _speak_amounts(reason.text, lang)


def build_script(
    rec: Recommendation,
    cand: Candidate,
    *,
    lang: Lang,
    product_display_name: str,
    manager_label: str,
    policyholder_label: str,
) -> str:
    premium_paise = cand.premium_paise if cand.premium_paise is not None else 0
    parts: list[str] = [
        HELLO[lang],
        INTRO[lang].format(manager=manager_label, policyholder=policyholder_label),
        ACTION[lang][cand.action],
        PRODUCT_LINE[lang].format(product=product_display_name),
        MONEY_LINE[lang].format(
            si=spoken_rupees(cand.sum_insured_paise, lang),
            premium=spoken_rupees(premium_paise, lang),
        ),
    ]
    for reason in cand.verdict_reasons[:2]:
        parts.append(_reason_text(reason, lang))
    if cand.continuity.credits_carried:
        top_credit = cand.continuity.credits_carried[0]
        phrase = SURVIVES[lang].get(top_credit)
        if phrase:
            parts.append(phrase)
    if cand.continuity.resets:
        top_reset = cand.continuity.resets[0].credit
        phrase = RESETS[lang].get(top_reset)
        if phrase:
            parts.append(phrase)
    if rec.counter_risks:
        parts.append(_reason_text(rec.counter_risks[0], lang))
    parts.append(QUESTION[lang])
    deduped: list[str] = []
    for part in parts:
        if not deduped or deduped[-1] != part:
            deduped.append(part)
    return " ".join(_sentence(part) for part in deduped)


def confirm_back_text(heard: Literal["yes", "no"], lang: Lang) -> str:
    return CONFIRM_BACK[lang].format(heard=CONFIRM_BACK_HEARD[lang][heard])


def _dump() -> None:
    """`python -m app.verification.scripts --dump` writes docs/demo/voice-script.md
    for the native-speaker read-back (ruling 8)."""
    import pathlib

    from app.contracts import builders

    rec = builders.recommendation_a()
    cand = next(c for c in rec.candidates if c.candidate_id == rec.chosen_candidate_id)
    product_display_name = "Super Star"
    manager_label = {"hi-IN": "आपकी बेटी", "en-IN": "your daughter"}
    policyholder_label = {"hi-IN": "आप", "en-IN": "you"}

    hi = build_script(rec, cand, lang="hi-IN", product_display_name=product_display_name,
                       manager_label=manager_label["hi-IN"], policyholder_label=policyholder_label["hi-IN"])
    en = build_script(rec, cand, lang="en-IN", product_display_name=product_display_name,
                       manager_label=manager_label["en-IN"], policyholder_label=policyholder_label["en-IN"])

    lines = [
        "# S11 voice script — household A, chosen candidate",
        "",
        "**Review checklist for the native-speaker read-back:**",
        "- Read the Hindi script aloud.",
        "- Confirm the number words (rupee and month amounts) sound natural.",
        "- Confirm \"हाँ\" / \"ना\" pronunciation is unambiguous when spoken by TTS.",
        "- Confirm the tone of respect (\"आप\", not \"तुम\") is used throughout.",
        "- Any correction goes into `phrases.py` / `scripts.py` / `words.py` and their tests.",
        "",
        "## Hindi",
        "",
        hi,
        "",
        "## English",
        "",
        en,
        "",
        "## Confirm-back sentences",
        "",
        f"- Hindi, heard yes: {confirm_back_text('yes', 'hi-IN')}",
        f"- Hindi, heard no: {confirm_back_text('no', 'hi-IN')}",
        f"- English, heard yes: {confirm_back_text('yes', 'en-IN')}",
        f"- English, heard no: {confirm_back_text('no', 'en-IN')}",
        "",
    ]
    out = pathlib.Path(__file__).resolve().parents[4] / "docs" / "demo" / "voice-script.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {out}")


if __name__ == "__main__":
    import sys

    if "--dump" in sys.argv:
        _dump()
    else:
        print("usage: python -m app.verification.scripts --dump")
