"""The demo household, its policy in force, and four quotes. All people, insurers and products are fictitious;
premiums are illustrative. Dates are derived from the renewal date so the porting window stays valid."""
from datetime import date, timedelta

from railsmock.config import Settings
from railsmock.hashing import terms_hash

POLICY_REF = "SHF-2019-004821"
FIRST_ENROLLED_OFFSET_YEARS = 7

# Waiting periods of the policy in force, in months (initial waiting is 30 days).
PED_MONTHS, SPECIFIC_MONTHS, MORATORIUM_MONTHS = 36, 24, 60


def _years_before(d: date, years: int) -> date:
    return d.replace(year=d.year - years)


def _months_between(start: date, end: date) -> int:
    return (end.year - start.year) * 12 + (end.month - start.month) - (1 if end.day < start.day else 0)


def rupees(paise: int) -> str:
    r = paise // 100
    s = str(r)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        s = ",".join(([head] if head else []) + groups) + "," + tail
    return f"₹{s}"


def continuity_for(member_since: date, as_of: date) -> dict:
    months = _months_between(member_since, as_of)

    def clock(required: int) -> dict:
        return {"required_months": required, "served_months": min(months, required),
                "status": "completed" if months >= required else "in_progress"}

    return {
        "continuous_months": months,
        "initial_waiting": {"required_days": 30, "status": "completed" if months >= 1 else "in_progress"},
        "pre_existing_disease_waiting": clock(PED_MONTHS),
        "specific_illness_waiting": clock(SPECIFIC_MONTHS),
        "moratorium": clock(MORATORIUM_MONTHS),
    }


def household(s: Settings) -> dict:
    return {
        "household_id": "hh_sharma",
        "city": "Mumbai",
        "pincode": "400053",
        "policyholder": {"name": "Kamla Sharma", "age": 63, "preferred_language": "hi-IN",
                         "whatsapp": s.policyholder_phone},
        "members": [
            {"member_token": "MEMBER_01", "name": "Kamla Sharma", "relationship": "self", "age": 63,
             "declared_conditions": ["hypertension"]},
            {"member_token": "MEMBER_02", "name": "Suresh Sharma", "relationship": "spouse", "age": 66,
             "declared_conditions": []},
        ],
        "helper": {"name": "Anjali Sharma", "relationship": "daughter"},
        "constraints": {
            "max_annual_premium_paise": 4500000,
            "min_sum_insured_paise": 100000000,
            "room_rent": "no_cap",
            "must_be_cashless_at": ["Kokilaben Dhirubhai Ambani Hospital, Andheri West"],
            "port_only_if_saving_at_least_percent": 15,
        },
    }


def policy_in_force(s: Settings) -> dict:
    renewal = s.renewal_date
    enrolled = _years_before(renewal, FIRST_ENROLLED_OFFSET_YEARS)
    as_of = min(s.today(), renewal)
    return {
        "policy_ref": POLICY_REF,
        "policy_number_masked": "ending 4821",
        "insurer": "Suraksha Health Insurance Ltd",
        "product": "Suraksha Family Floater",
        "uin": "SURHLIP19001V011920",
        "policy_type": "floater",
        "sum_insured_paise": 50000000,
        "cumulative_bonus_paise": 30000000,
        "premium_paise": 3650000,
        "period_start": (renewal - timedelta(days=365)).isoformat(),
        "period_end": (renewal - timedelta(days=1)).isoformat(),
        "renewal_date": renewal.isoformat(),
        "grace_period_ends": (renewal + timedelta(days=30)).isoformat(),
        "first_enrolled": enrolled.isoformat(),
        "porting_window": {"opens": (renewal - timedelta(days=60)).isoformat(),
                           "closes": (renewal - timedelta(days=30)).isoformat()},
        "terms": CURRENT_TERMS,
        "members": [
            {"member_token": "MEMBER_01", "member_since": enrolled.isoformat(), "continuity": continuity_for(enrolled, as_of)},
            {"member_token": "MEMBER_02", "member_since": enrolled.isoformat(), "continuity": continuity_for(enrolled, as_of)},
        ],
        "claims": [],
        "source": "Bima Sugam policy record (mock)",
    }


CURRENT_TERMS = {
    "insurer": "Suraksha Health Insurance Ltd", "product": "Suraksha Family Floater", "uin": "SURHLIP19001V011920",
    "policy_type": "floater", "members": ["MEMBER_01", "MEMBER_02"],
    "sum_insured_paise": 50000000, "premium_paise": 3890000,
    "room_rent": "capped", "room_rent_limit_paise_per_day": 500000, "proportionate_deduction": True,
    "copay_percent": 0, "copay_condition": None,
    "initial_waiting_days": 30, "ped_waiting_months": 36, "specific_waiting_months": 24,
    "restoration": "none", "cumulative_bonus": "10% a year, up to 100%",
    "pre_hospitalisation_days": 30, "post_hospitalisation_days": 60,
    "network_includes": ["Kokilaben Dhirubhai Ambani Hospital, Andheri West"],
}

_QUOTES = [
    {
        "quote_ref": "q_renew_suraksha_floater",
        "action": "renew",
        "terms": CURRENT_TERMS,
        "continuity_effect": {
            "summary": "Everything carries: same policy renewed without a break.",
            "carries": ["pre_existing_disease_waiting", "specific_illness_waiting", "moratorium", "cumulative_bonus"],
            "resets": [],
        },
        "underwriting": "not required",
        "unknowns": [],
    },
    {
        "quote_ref": "q_migrate_suraksha_plus",
        "action": "migrate",
        "terms": {
            **CURRENT_TERMS, "product": "Suraksha Family Plus", "uin": "SURHLIP22004V012122",
            "sum_insured_paise": 100000000, "premium_paise": 4420000,
            "room_rent": "any_room", "room_rent_limit_paise_per_day": None, "proportionate_deduction": False,
            "restoration": "100% of sum insured, unlimited times", "cumulative_bonus": "50% a year, up to 100%",
            "pre_hospitalisation_days": 60, "post_hospitalisation_days": 180,
        },
        "continuity_effect": {
            "summary": "Same insurer. Waiting periods already served carry for the first ₹5,00,000; "
                       "they start again only on the extra ₹5,00,000 of cover.",
            "carries": ["pre_existing_disease_waiting (up to ₹5,00,000)", "specific_illness_waiting (up to ₹5,00,000)",
                        "moratorium (up to ₹5,00,000)"],
            "resets": ["waiting periods on the enhanced ₹5,00,000"],
        },
        "underwriting": "may apply to the enhanced sum insured",
        "unknowns": ["Whether the accrued cumulative bonus of ₹3,00,000 moves to the new plan or is converted."],
    },
    {
        "quote_ref": "q_port_nirmal_arogya",
        "action": "port",
        "terms": {
            "insurer": "Nirmal General Insurance Ltd", "product": "Arogya Shield", "uin": "NIRHLIP21007V012021",
            "policy_type": "floater", "members": ["MEMBER_01", "MEMBER_02"],
            "sum_insured_paise": 100000000, "premium_paise": 3990000,
            "room_rent": "any_room", "room_rent_limit_paise_per_day": None, "proportionate_deduction": False,
            "copay_percent": 0, "copay_condition": None,
            "initial_waiting_days": 30, "ped_waiting_months": 36, "specific_waiting_months": 24,
            "restoration": "100% of sum insured, once a year", "cumulative_bonus": "20% a year, up to 100%",
            "pre_hospitalisation_days": 60, "post_hospitalisation_days": 90,
            "network_includes": ["Kokilaben Dhirubhai Ambani Hospital, Andheri West"],
        },
        "continuity_effect": {
            "summary": "Porting credit covers the previous sum insured plus bonus (₹8,00,000); waiting periods "
                       "start again on the rest. The accrued bonus itself does not continue as bonus.",
            "carries": ["waiting periods up to ₹8,00,000"],
            "resets": ["waiting periods on ₹2,00,000", "cumulative bonus"],
        },
        "underwriting": "required; the new insurer may load the premium or decline",
        "unknowns": [],
    },
    {
        "quote_ref": "q_port_sahyog_senior",
        "action": "port",
        "terms": {
            "insurer": "Sahyog Health Insurance Ltd", "product": "Senior Care Plus", "uin": "SAHHLIP23011V012223",
            "policy_type": "floater", "members": ["MEMBER_01", "MEMBER_02"],
            "sum_insured_paise": 100000000, "premium_paise": 3120000,
            "room_rent": "single_private_room", "room_rent_limit_paise_per_day": None, "proportionate_deduction": True,
            "copay_percent": 20, "copay_condition": "mandatory for members aged 61 and above",
            "initial_waiting_days": 30, "ped_waiting_months": 24, "specific_waiting_months": 24,
            "restoration": "none", "cumulative_bonus": "10% a year, up to 50%",
            "pre_hospitalisation_days": 30, "post_hospitalisation_days": 60,
            "network_includes": [],
        },
        "continuity_effect": {
            "summary": "Porting credit covers the previous sum insured plus bonus; waiting periods start again on the rest.",
            "carries": ["waiting periods up to ₹8,00,000"],
            "resets": ["waiting periods on ₹2,00,000", "cumulative bonus"],
        },
        "underwriting": "required",
        "unknowns": [],
    },
]


def quotes(s: Settings) -> list[dict]:
    renewal = s.renewal_date
    out = []
    for q in _QUOTES:
        valid_until = renewal - timedelta(days=30) if q["action"] == "port" else renewal - timedelta(days=1)
        out.append({
            **q,
            "premium_display": rupees(q["terms"]["premium_paise"]),
            "sum_insured_display": rupees(q["terms"]["sum_insured_paise"]),
            "terms_hash": terms_hash(q["terms"]),
            "valid_until": valid_until.isoformat(),
            "quote_version": 1,
        })
    return out


def quote(s: Settings, quote_ref: str) -> dict | None:
    return next((q for q in quotes(s) if q["quote_ref"] == quote_ref), None)
