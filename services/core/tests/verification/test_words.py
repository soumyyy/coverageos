import pytest
from app.verification.words import spoken_rupees, spoken_months

@pytest.mark.parametrize("paise,lang,expected", [
    (100_000_000, "en-IN", "ten lakh rupees"),
    (100_000_000, "hi-IN", "दस लाख रुपये"),
    (5_200_000,   "en-IN", "fifty-two thousand rupees"),
    (5_200_000,   "hi-IN", "बावन हज़ार रुपये"),
    (50_000_000,  "en-IN", "five lakh rupees"),
    (55_000_000,  "hi-IN", "पाँच लाख पचास हज़ार रुपये"),
    (1_000_000_000, "en-IN", "one crore rupees"),
    (1_000_000_000, "hi-IN", "एक करोड़ रुपये"),
    (100, "en-IN", "one rupee"),
    (100, "hi-IN", "एक रुपया"),
])
def test_spoken_rupees(paise, lang, expected):
    assert spoken_rupees(paise, lang) == expected

def test_rejects_fractional_rupees_and_negatives():
    with pytest.raises(ValueError):
        spoken_rupees(150, "en-IN")
    with pytest.raises(ValueError):
        spoken_rupees(-100, "hi-IN")

def test_months():
    assert spoken_months(84, "en-IN") == "eighty-four months"
    assert spoken_months(84, "hi-IN") == "चौरासी महीने"

def test_words_never_empty_or_digits():
    for paise in range(0, 400_000_000, 2_000_000):
        for lang in ("hi-IN", "en-IN"):
            s = spoken_rupees(paise, lang)
            assert s
            assert not any(ch.isdigit() for ch in s)
    for months in range(0, 200):
        for lang in ("hi-IN", "en-IN"):
            s = spoken_months(months, lang)
            assert s
            assert not any(ch.isdigit() for ch in s)
