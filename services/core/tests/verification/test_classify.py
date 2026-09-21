import pytest
from app.verification.models import TranscriptLine
from app.verification.classify import classify_turn, classify_call


def _line(text: str, speaker: str = "callee", t=0.0) -> TranscriptLine:
    return TranscriptLine(speaker=speaker, text=text, t_start_s=t, t_end_s=t + 1.0)


@pytest.mark.parametrize("text", [
    "haan", "हाँ सही है", "हां", "जी हाँ", "मंज़ूर है", "मंजूर है", "yes okay", "OK",
])
def test_classify_turn_yes(text):
    assert classify_turn([_line(text)]) == "yes"


@pytest.mark.parametrize("text", [
    "nahi", "नहीं अभी मत करो", "रुको", "don't do it", "don’t", "stop",
])
def test_classify_turn_no(text):
    assert classify_turn([_line(text)]) == "no"


@pytest.mark.parametrize("text", [
    "haan nahi", "shayad",
])
def test_classify_turn_unclear(text):
    assert classify_turn([_line(text)]) == "unclear"


def test_classify_turn_silent_on_empty_text():
    assert classify_turn([_line("")]) == "silent"


def test_classify_turn_silent_on_no_callee_lines():
    assert classify_turn([]) == "silent"
    assert classify_turn([_line("haan", speaker="agent")]) == "silent"


def test_classify_turn_substring_regression_sunna():
    assert classify_turn([_line("sunna")]) == "unclear"


def test_classify_turn_substring_regression_naani():
    assert classify_turn([_line("नानी")]) == "unclear"


def test_classify_call_case1_confirmed():
    t1 = [_line("haan")]
    t2 = [_line("haan, sahi hai")]
    assert classify_call(t1, t2) == ("confirmed", 0.9)


def test_classify_call_case3_unclear_disagree():
    t1 = [_line("haan")]
    t2 = [_line("nahi")]
    assert classify_call(t1, t2) == ("unclear", 0.6)


def test_classify_call_declined_confirmed_back():
    t1 = [_line("nahi")]
    t2 = [_line("haan sahi hai")]
    assert classify_call(t1, t2) == ("declined", 0.9)


def test_classify_call_declined_no_turn2():
    t1 = [_line("nahi")]
    assert classify_call(t1, None) == ("declined", 0.6)


def test_classify_call_silent_turn1_is_no_answer():
    assert classify_call([], None) == ("no_answer", 0.0)


def test_classify_call_devanagari_confirmed():
    t1 = [_line("हाँ सही है")]
    t2 = [_line("हाँ")]
    assert classify_call(t1, t2) == ("confirmed", 0.9)


def test_classify_call_devanagari_declined():
    t1 = [_line("नहीं अभी मत करो")]
    t2 = [_line("हाँ")]
    assert classify_call(t1, t2) == ("declined", 0.9)


def test_classify_call_unclear_turn1_no_confirm_back():
    assert classify_call([_line("shayad")], [_line("haan")]) == ("unclear", 0.6)


def test_classify_call_yes_then_silent_is_unclear():
    assert classify_call([_line("haan")], []) == ("unclear", 0.6)


def test_classify_call_yes_then_none_is_unclear():
    assert classify_call([_line("haan")], None) == ("unclear", 0.6)
