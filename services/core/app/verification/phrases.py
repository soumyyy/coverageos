"""Static Hindi/English phrase tables for the deterministic voice script. No LLM."""
from typing import Literal

from app.contracts.continuity import Action, CreditType

Lang = Literal["hi-IN", "en-IN"]

HELLO: dict[Lang, str] = {
    "hi-IN": "नमस्ते।",
    "en-IN": "Hello.",
}

INTRO: dict[Lang, str] = {
    "hi-IN": "{manager} ने {policyholder} के लिए एक बदलाव चुना है।",
    "en-IN": "{manager} has chosen a change for {policyholder}.",
}

ACTION: dict[Lang, dict[Action, str]] = {
    "hi-IN": {
        Action.renew: "आपकी पॉलिसी रिन्यू की जा रही है।",
        Action.si_change: "आपके कवर की रकम बदली जा रही है।",
        Action.migrate: "आपकी पॉलिसी बदली जा रही है।",
        Action.port: "आपकी पॉलिसी नई बीमा कंपनी में पोर्ट की जा रही है।",
    },
    "en-IN": {
        Action.renew: "Your policy is being renewed.",
        Action.si_change: "Your cover amount is changing.",
        Action.migrate: "Your policy is changing.",
        Action.port: "Your policy is being ported to a new insurer.",
    },
}

PRODUCT_LINE: dict[Lang, str] = {
    "hi-IN": "नया प्लान है {product}।",
    "en-IN": "The plan is {product}.",
}

MONEY_LINE: dict[Lang, str] = {
    "hi-IN": "कवर की रकम {si} है और सालाना प्रीमियम {premium} है।",
    "en-IN": "The cover is {si} and the yearly premium is {premium}.",
}

# Reason code -> Hindi phrase. English uses the ReasonItem's own `text`.
# Covers every code in fixtures/api/*.json and app/contracts/builders.py;
# an unknown code falls back to the English text (test_every_fixture_reason_code_has_a_hindi_phrase
# fails loudly if a fixture code is missing here).
REASON_HI: dict[str, str] = {
    "FIXES_ROOM_CAP": "अब आप किसी भी कमरे में भर्ती हो सकते हैं, पहले जैसी कमरे की सीमा नहीं रहेगी।",
    "KEEPS_MORATORIUM": "पहले से पूरी हो चुकी वेटिंग अवधि बरकरार रहेगी।",
    "RESETS_ON_ENHANCED_PORTION": "बढ़ी हुई रकम पर वेटिंग अवधि नए सिरे से शुरू होगी।",
    "BONUS_TRANSFER_TERMS": "जमा बोनस को नई पॉलिसी में ट्रांसफर करने की शर्तें अभी साफ नहीं हैं।",
    "ENHANCEMENT_UNDERWRITING": "बढ़ी हुई रकम के हिस्से की बीमा कंपनी अलग से जांच कर सकती है।",
    "MI-ROOM-CAP": "पहले कमरे के किराए की एक सीमा थी।",
}

# Top "survives" item, from ContinuityReport.credits_carried[0].
SURVIVES: dict[Lang, dict[CreditType, str]] = {
    "hi-IN": {
        CreditType.moratorium: "पहले से पूरी हो चुकी वेटिंग अवधि साथ जाएगी।",
        CreditType.ped_waiting: "पहले से पूरी हो चुकी बीमारी की वेटिंग अवधि साथ जाएगी।",
        CreditType.specific_waiting: "पहले से पूरी हो चुकी खास वेटिंग अवधि साथ जाएगी।",
        CreditType.initial_waiting: "शुरुआती वेटिंग अवधि दोबारा नहीं लगेगी।",
        CreditType.bonus: "आपका जमा हुआ बोनस साथ जाएगा।",
        CreditType.sum_insured: "आपकी मौजूदा कवर राशि सुरक्षित रहेगी।",
    },
    "en-IN": {
        CreditType.moratorium: "The waiting period you've already completed carries over.",
        CreditType.ped_waiting: "The waiting period already served for existing conditions carries over.",
        CreditType.specific_waiting: "The specific-condition waiting period already served carries over.",
        CreditType.initial_waiting: "The initial waiting period will not apply again.",
        CreditType.bonus: "Your accumulated bonus carries over.",
        CreditType.sum_insured: "Your current cover amount is protected.",
    },
}

# Top "resets" item, from ContinuityReport.resets[0].credit.
RESETS: dict[Lang, dict[CreditType, str]] = {
    "hi-IN": {
        CreditType.moratorium: "बढ़ी हुई रकम पर वेटिंग अवधि नए सिरे से शुरू होगी।",
        CreditType.ped_waiting: "बढ़ी हुई रकम पर बीमारी की वेटिंग अवधि नए सिरे से शुरू होगी।",
        CreditType.specific_waiting: "बढ़ी हुई रकम पर खास वेटिंग अवधि नए सिरे से शुरू होगी।",
        CreditType.initial_waiting: "शुरुआती वेटिंग अवधि दोबारा लागू होगी।",
        CreditType.bonus: "जमा बोनस का एक हिस्सा साथ नहीं जाएगा।",
        CreditType.sum_insured: "कवर राशि का एक हिस्सा नए सिरे से शुरू होगा।",
    },
    "en-IN": {
        CreditType.moratorium: "The waiting period on the additional amount starts fresh.",
        CreditType.ped_waiting: "The waiting period for existing conditions on the additional amount starts fresh.",
        CreditType.specific_waiting: "The specific-condition waiting period on the additional amount starts fresh.",
        CreditType.initial_waiting: "The initial waiting period applies again.",
        CreditType.bonus: "Part of the accumulated bonus will not carry over.",
        CreditType.sum_insured: "Part of the cover amount starts fresh.",
    },
}

QUESTION: dict[Lang, str] = {
    "hi-IN": "क्या आप इस बदलाव के लिए हाँ कहते हैं? कृपया हाँ या ना बोलिए।",
    "en-IN": "Do you agree to this change? Please say yes or no.",
}

CONFIRM_BACK: dict[Lang, str] = {
    "hi-IN": "मैंने सुना: {heard}। क्या यह सही है?",
    "en-IN": "I heard: {heard}. Is that right?",
}

CONFIRM_BACK_HEARD: dict[Lang, dict[Literal["yes", "no"], str]] = {
    "hi-IN": {"yes": "हाँ", "no": "ना"},
    "en-IN": {"yes": "yes", "no": "no"},
}
