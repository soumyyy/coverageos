"""Write the AgenticOrg Knowledge Base documents from the same demo data the mock rails serve, so the agent's
knowledge and the rails can never disagree. Usage: uv run python -m evals.build_kb ../../docs/round3/kb"""
import sys
from dataclasses import replace
from datetime import date
from pathlib import Path

from railsmock import demo_data
from railsmock.config import load

FIELD_LABELS = {
    "sum_insured_paise": "Sum insured", "premium_paise": "Annual premium (incl. GST)", "room_rent": "Room rent",
    "room_rent_limit_paise_per_day": "Room rent limit per day", "proportionate_deduction": "Proportionate deduction",
    "copay_percent": "Co-pay %", "copay_condition": "Co-pay applies when", "initial_waiting_days": "Initial waiting (days)",
    "ped_waiting_months": "Pre-existing disease waiting (months)", "specific_waiting_months": "Specific illness waiting (months)",
    "restoration": "Restoration", "cumulative_bonus": "Cumulative bonus", "pre_hospitalisation_days": "Pre-hospitalisation (days)",
    "post_hospitalisation_days": "Post-hospitalisation (days)", "network_includes": "Cashless network includes",
}


def fmt(key, value):
    if "_paise" in key and isinstance(value, int):
        return demo_data.rupees(value)
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, list):
        return ", ".join(value) or "none listed"
    return "none" if value is None else str(value)


def household_doc(s) -> str:
    h, p = demo_data.household(s), demo_data.policy_in_force(s)
    c = h["constraints"]
    lines = [
        "# Coverage KB 1: the Sharma household and the policy in force",
        "", "Source: Coverage Insurance Memory (household) and the policy record. All people and insurers are fictitious.", "",
        "## Household", f"- Policyholder: {h['policyholder']['name']}, age {h['policyholder']['age']}, prefers Hindi (hi-IN).",
        f"- City: {h['city']} {h['pincode']}.",
        *[f"- Member {m['member_token']}: {m['name']}, {m['relationship']}, age {m['age']}, declared conditions: "
          f"{', '.join(m['declared_conditions']) or 'none'}." for m in h["members"]],
        f"- Family helper: {h['helper']['name']} ({h['helper']['relationship']}). The helper can encourage a reply but cannot approve.",
        "", "## The household's own constraints",
        f"- Maximum annual premium: {demo_data.rupees(c['max_annual_premium_paise'])}.",
        f"- Minimum sum insured: {demo_data.rupees(c['min_sum_insured_paise'])}.",
        "- Room rent: no cap wanted.",
        f"- Must stay cashless at: {', '.join(c['must_be_cashless_at'])}.",
        f"- Port to a new insurer only if it saves at least {c['port_only_if_saving_at_least_percent']}% against renewing the current policy.",
        "", "## Policy in force",
        f"- Policy ref {p['policy_ref']} ({p['policy_number_masked']}), {p['insurer']}, {p['product']}, UIN {p['uin']}, {p['policy_type']}.",
        f"- Sum insured {demo_data.rupees(p['sum_insured_paise'])} plus cumulative bonus {demo_data.rupees(p['cumulative_bonus_paise'])}.",
        f"- Current annual premium {demo_data.rupees(p['premium_paise'])}.",
        f"- Period {p['period_start']} to {p['period_end']}. Renewal date {p['renewal_date']}. Grace period ends {p['grace_period_ends']}.",
        f"- Continuously insured since {p['first_enrolled']}.",
        f"- Porting window: {p['porting_window']['opens']} to {p['porting_window']['closes']} (60 to 30 days before renewal).",
        "", "### Terms of the policy in force",
        *[f"- {FIELD_LABELS.get(k, k)}: {fmt(k, v)}" for k, v in p["terms"].items()
          if k in FIELD_LABELS and k not in ("sum_insured_paise", "premium_paise")],
        "", "### Continuity earned (per member)",
    ]
    for m in p["members"]:
        cont = m["continuity"]
        lines.append(f"- {m['member_token']}: continuous {cont['continuous_months']} months. Pre-existing disease waiting "
                     f"{cont['pre_existing_disease_waiting']['status']}, specific illness waiting {cont['specific_illness_waiting']['status']}, "
                     f"moratorium {cont['moratorium']['status']}.")
    return "\n".join(lines) + "\n"


def quotes_doc(s) -> str:
    lines = ["# Coverage KB 2: renewal quotes for policy " + demo_data.POLICY_REF, "",
             "Source: insurer quotes (Bima Sugam policy and quote rail). Premiums are illustrative. Each quote has a terms "
             "fingerprint (terms_hash); approval is for that exact fingerprint and amount.", ""]
    for q in demo_data.quotes(s):
        t = q["terms"]
        lines += [f"## {q['quote_ref']}: {q['action']} to {t['insurer']} {t['product']}",
                  f"- Annual premium {q['premium_display']}; sum insured {q['sum_insured_display']}; valid until {q['valid_until']}.",
                  f"- terms_hash: {q['terms_hash']}",
                  *[f"- {FIELD_LABELS.get(k, k)}: {fmt(k, v)}" for k, v in t.items() if k in FIELD_LABELS and k not in ("sum_insured_paise", "premium_paise")],
                  f"- Continuity: {q['continuity_effect']['summary']}",
                  f"- Underwriting: {q['underwriting']}.",
                  f"- Unknowns: {'; '.join(q['unknowns']) or 'none'}", ""]
    return "\n".join(lines)


RULES = """# Coverage KB 3: rules Coverage follows

## Continuity (IRDAI portability and migration, simplified for this demo)
- Renewing the same policy without a break keeps every waiting period served, the moratorium and the cumulative bonus.
- Migration (same insurer, new product) and porting (new insurer) credit waiting periods already served up to the previous sum insured (porting: plus accrued bonus). On any extra cover the waiting periods start again.
- Porting is allowed only between 60 and 30 days before the renewal date. Outside that window, only renewal or migration are possible.
- The new insurer may underwrite a port or an increase in cover: it can load the premium or decline.
- If the policy is not renewed by the end of the grace period, continuity is lost: waiting periods start again.

## Approval (Coverage's own rules)
- Coverage proposes one option at one price, with reasons for every option and the unknowns. The policyholder approves; nobody else can.
- A yes that contains a question or a condition is not a yes. Silence is never a yes.
- Before paying, Coverage rechecks the insurer's final terms. If anything changed (premium, room rent, co-pay, version), nothing is paid and the policyholder decides again.
- Coverage never asks for, accepts or repeats an OTP, card number, bank details or UPI PIN.
- Coverage always keeps "renew the current policy" as the fallback so the household is never left uncovered.

## Payment
- Premiums are paid through Pine Labs hosted checkout. Coverage creates the order for the exact approved amount and reads its status; only PROCESSED means paid. A failed or unclear payment is never retried without reading the order first.
"""


def main(out: str) -> None:
    s = replace(load(), renewal_date=date(2026, 11, 15), today_override=date(2026, 10, 2))
    d = Path(out)
    d.mkdir(parents=True, exist_ok=True)
    (d / "coverage-kb-1-household-and-policy.md").write_text(household_doc(s))
    (d / "coverage-kb-2-renewal-quotes.md").write_text(quotes_doc(s))
    (d / "coverage-kb-3-rules.md").write_text(RULES)
    print(f"wrote 3 KB documents to {d}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "kb")
