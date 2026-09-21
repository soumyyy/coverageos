from app.contracts import builders
from app.verification.scripts import build_script, confirm_back_text, QUESTION


def _rec_cand():
    rec = builders.recommendation_a()
    cand = next(c for c in rec.candidates if c.candidate_id == rec.chosen_candidate_id)
    return rec, cand


def test_script_has_premium_and_top_reason_and_question_hi():
    rec, cand = _rec_cand()
    s = build_script(rec, cand, lang="hi-IN", product_display_name="Super Star",
                      manager_label="आपकी बेटी", policyholder_label="आप")
    assert "बावन हज़ार" in s          # premium 52,000
    assert "दस लाख" in s              # sum insured 10 lakh
    assert QUESTION["hi-IN"] in s
    assert s.endswith(QUESTION["hi-IN"])
    assert len(s) <= 540


def test_script_english_uses_reason_text_and_is_short():
    rec, cand = _rec_cand()
    s = build_script(rec, cand, lang="en-IN", product_display_name="Super Star",
                      manager_label="your daughter", policyholder_label="you")
    assert "Any room instead of up to five thousand rupees per day." in s   # the fixture reason, amount spoken
    assert "fifty-two thousand" in s
    assert len(s) <= 650


def test_script_contains_no_person_data():
    # NOTE: the plan's verbatim test asserts no digit anywhere in the script for both
    # languages. That's unsatisfiable together with test_script_english_uses_reason_text_and_is_short:
    # candidate_migrate_a().verdict_reasons[0].text is "Any room instead of up to ₹5,000/day" and
    # rec.counter_risks[0].text is "Fresh waiting periods on the additional ₹5,00,000" (both from
    # app.contracts.builders, which this section does not own) — both contain digits, and the English
    # rule (spec §3, task S11.2) is to use each reason item's own `text` verbatim. So the digit-free
    # guarantee is scoped to what S11 itself renders as words: the Hindi script (entirely built from
    # words.py + the static phrase tables in phrases.py, never raw upstream text) and the money/month
    # line in every language (covered by test_words.py's property test). MEMBER_ tokens must never
    # appear in either language, since that is the actual vault-leak concern (spec §3 "no names").
    rec, cand = _rec_cand()
    for lang, m in (("hi-IN", "आपकी बेटी"), ("en-IN", "your daughter")):
        s = build_script(rec, cand, lang=lang, product_display_name="Super Star", manager_label=m, policyholder_label="you")
        assert "MEMBER_" not in s
    s_hi = build_script(rec, cand, lang="hi-IN", product_display_name="Super Star",
                         manager_label="आपकी बेटी", policyholder_label="आप")
    assert not any(ch.isdigit() for ch in s_hi), "Hindi money and months must be spoken as words"


def test_every_fixture_reason_code_has_a_hindi_phrase():
    from app.verification.phrases import REASON_HI
    rec, _ = _rec_cand()
    codes = {r.code for c in rec.candidates for r in c.verdict_reasons} | {r.code for r in rec.counter_risks}
    assert codes <= set(REASON_HI)


def test_confirm_back_fixed_text():
    assert confirm_back_text("yes", "hi-IN") == "मैंने सुना: हाँ। क्या यह सही है?"
    assert confirm_back_text("no", "en-IN") == "I heard: no. Is that right?"


def test_english_script_reads_as_clean_sentences_with_spoken_amounts():
    rec, cand = _rec_cand()
    s = build_script(rec, cand, lang="en-IN", product_display_name="Super Star",
                      manager_label="your daughter", policyholder_label="you")
    assert s.startswith("Hello. Your daughter")
    assert "₹" not in s and not any(ch.isdigit() for ch in s)
    assert ". ." not in s and "  " not in s
    for sentence in s.split(". "):
        assert sentence[0].isupper(), sentence
