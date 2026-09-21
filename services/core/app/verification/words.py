"""Rupees and months spoken as Hindi or English words. No LLM, no I/O."""
from typing import Literal

Lang = Literal["hi-IN", "en-IN"]

HI_0_99 = [
    "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ", "दस", "ग्यारह", "बारह", "तेरह", "चौदह",
    "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
    "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
    "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
    "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चौवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
    "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
    "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
    "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उन्यासी",
    "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
    "नब्बे", "इक्यानबे", "बानवे", "तिरानवे", "चौरानवे", "पंचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे",
]

EN_0_19 = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
]
EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]


def _en_0_99(n: int) -> str:
    if n < 20:
        return EN_0_19[n]
    tens, rem = divmod(n, 10)
    return EN_TENS[tens] if rem == 0 else f"{EN_TENS[tens]}-{EN_0_19[rem]}"


def _en_number_words(n: int) -> str:
    if n == 0:
        return "zero"
    crore, rem = divmod(n, 10_000_000)
    lakh, rem = divmod(rem, 100_000)
    thousand, rem = divmod(rem, 1000)
    hundred, rest = divmod(rem, 100)
    parts: list[str] = []
    if crore:
        parts.append(f"{_en_0_99(crore)} crore")
    if lakh:
        parts.append(f"{_en_0_99(lakh)} lakh")
    if thousand:
        parts.append(f"{_en_0_99(thousand)} thousand")
    if hundred:
        parts.append(f"{_en_0_99(hundred)} hundred")
    if rest:
        parts.append(_en_0_99(rest))
    return " ".join(parts)


def _hi_number_words(n: int) -> str:
    if n == 0:
        return HI_0_99[0]
    crore, rem = divmod(n, 10_000_000)
    lakh, rem = divmod(rem, 100_000)
    thousand, rem = divmod(rem, 1000)
    hundred, rest = divmod(rem, 100)
    parts: list[str] = []
    if crore:
        parts.append(f"{HI_0_99[crore]} करोड़")
    if lakh:
        parts.append(f"{HI_0_99[lakh]} लाख")
    if thousand:
        parts.append(f"{HI_0_99[thousand]} हज़ार")
    if hundred:
        parts.append(f"{HI_0_99[hundred]} सौ")
    if rest:
        parts.append(HI_0_99[rest])
    return " ".join(parts)


def spoken_rupees(paise: int, lang: Lang) -> str:
    if paise < 0 or paise % 100 != 0:
        raise ValueError(f"paise must be a non-negative multiple of 100, got {paise}")
    rupees = paise // 100
    if lang == "en-IN":
        return "one rupee" if rupees == 1 else f"{_en_number_words(rupees)} rupees"
    return "एक रुपया" if rupees == 1 else f"{_hi_number_words(rupees)} रुपये"


def spoken_months(months: int, lang: Lang) -> str:
    if months < 0:
        raise ValueError(f"months must be non-negative, got {months}")
    if lang == "en-IN":
        return "one month" if months == 1 else f"{_en_number_words(months)} months"
    return "एक महीना" if months == 1 else f"{_hi_number_words(months)} महीने"
