"""ComparableTerms construction (S06 section 3). Pure: no clock, no network."""
from typing import Protocol
from app.contracts.common import Model, Paise
from app.contracts.continuity import Action, ContinuityReport, CreditType
from app.contracts.corpus import ProductVersion, QuoteSnapshot
from app.contracts.decision import Candidate, Recommendation
from app.contracts.gate import ComparableTerms, MemberTerms
from app.contracts.memory import PolicyRecord
from app.contracts.terms import CopayRule, CopayTrigger, PolicyTerms, PolicyType, RoomRentRule, Sublimit
from app.gate.errors import TermsNotVerified

class CorpusRegistry(Protocol):
    def product(self, product_id: str) -> ProductVersion: ...
    def quote(self, quote_id: str) -> QuoteSnapshot: ...

class MemberAges(Model):
    age: int
    entry_age: int

class AssemblyInputs(Model):
    """Everything the pure builder needs. Serialised as the input of fixtures/comparable_terms_vectors.json."""
    action: Action
    insurer_id: str
    product_id: str
    uin: str
    terms: PolicyTerms
    policy_type: PolicyType
    sum_insured_paise: Paise
    premium_paise: Paise
    gst_included: bool
    continuity: ContinuityReport
    member_ages: dict[str, MemberAges]
    cumulative_bonus_paise: Paise

def _known(terms: PolicyTerms, name: str):
    fact = getattr(terms, name)
    if fact.value is None:
        raise TermsNotVerified(f"{name} is not a known value for this product")
    return fact.value

def _room_rent_at(rule: RoomRentRule, si: int) -> RoomRentRule:
    for b in rule.bands:
        if b.si_min_paise <= si and (b.si_max_paise is None or si < b.si_max_paise):
            return RoomRentRule(bands=[b], proportionate_deduction=rule.proportionate_deduction)
    raise TermsNotVerified(f"no room-rent band covers sum insured {si}")

def _copay_key(c: CopayRule) -> tuple:
    return (c.trigger.value, -1 if c.threshold_age is None else c.threshold_age, c.percent)

def _kept_copays(rules: list[CopayRule]) -> list[CopayRule]:
    """Mandatory rules plus conditional ones (hashed too, so adding one is detected). Optional, un-opted rules are dropped."""
    return sorted((r for r in rules if r.mandatory or r.trigger != CopayTrigger.optional_opted), key=_copay_key)

def _effective_copay(rules: list[CopayRule], ages: MemberAges, action: Action) -> float:
    pct = 0.0
    for r in rules:
        if not r.mandatory:
            continue
        if r.trigger == CopayTrigger.always:
            pct += r.percent
        elif r.trigger == CopayTrigger.entry_age_gte and r.threshold_age is not None:
            # a migrate or port starts a new entry with the target insurer, so current age counts
            basis = ages.age if action in (Action.migrate, Action.port) else ages.entry_age
            if basis >= r.threshold_age:
                pct += r.percent
        elif r.trigger == CopayTrigger.age_gte and r.threshold_age is not None and ages.age >= r.threshold_age:
            pct += r.percent
    return min(pct, 100.0)

def _sublimits_at(items: list[Sublimit], si: int) -> list[Sublimit]:
    kept = [s for s in items
            if (s.si_min_paise is None or s.si_min_paise <= si) and (s.si_max_paise is None or si < s.si_max_paise)]
    return sorted(kept, key=lambda s: (s.category.value, s.basis))

def _deductible(terms: PolicyTerms) -> int:
    for opt in _known(terms, "deductible_options"):
        if opt.mandatory and opt.kind.value != "none" and opt.amounts_paise:
            return min(opt.amounts_paise)
    return 0

def assemble_comparable_terms(inp: AssemblyInputs) -> ComparableTerms:
    t, si, rep = inp.terms, inp.sum_insured_paise, inp.continuity
    copays = _kept_copays(_known(t, "copays"))
    members = []
    for m in sorted(rep.members, key=lambda x: x.member_token):
        ages = inp.member_ages.get(m.member_token)
        if ages is None:
            raise TermsNotVerified(f"no age data for {m.member_token}")
        members.append(MemberTerms(
            member_token=m.member_token,
            copay_percent_effective=_effective_copay(copays, ages, inp.action),
            ped_waiting_remaining_months=max((tr.ped_wait.remaining_months for tr in m.tranches), default=0),
            specific_waiting_remaining_months=max((tr.specific_wait.remaining_months for tr in m.tranches), default=0)))
    return ComparableTerms(
        action=inp.action, insurer_id=inp.insurer_id, product_id=inp.product_id, uin=inp.uin, policy_type=inp.policy_type,
        member_tokens=sorted(m.member_token for m in rep.members),
        sum_insured_paise=si,
        cumulative_bonus_paise=inp.cumulative_bonus_paise if CreditType.bonus in rep.credits_carried else 0,
        premium_paise=inp.premium_paise, gst_included=inp.gst_included,
        room_rent=_room_rent_at(_known(t, "room_rent"), si), copays=copays, deductible_paise=_deductible(t),
        restoration=_known(t, "restoration"), bonus=_known(t, "bonus"),
        sublimits=_sublimits_at(_known(t, "sublimits"), si), members=members,
        credits_carried=sorted(rep.credits_carried, key=lambda c: c.value),
        period_start=rep.renewal_date)

def assembly_inputs(rec: Recommendation, candidate_id: str, policy: PolicyRecord, registry: CorpusRegistry) -> AssemblyInputs:
    cand: Candidate = next((c for c in rec.candidates if c.candidate_id == candidate_id), None)
    if cand is None:
        raise TermsNotVerified(f"candidate {candidate_id} is not in recommendation {rec.recommendation_id}")
    if cand.quote_id is None:
        raise TermsNotVerified(f"candidate {candidate_id} has no quote")
    product, quote = registry.product(cand.product_id), registry.quote(cand.quote_id)
    if quote.sum_insured_paise != cand.sum_insured_paise:
        raise TermsNotVerified("quote sum insured differs from the candidate")
    ages = {}
    for m in policy.schedule.members:
        if m.age.value is None or m.entry_age.value is None:
            raise TermsNotVerified(f"age or entry age unknown for {m.member_token}")
        ages[m.member_token] = MemberAges(age=m.age.value, entry_age=m.entry_age.value)
    return AssemblyInputs(
        action=cand.action, insurer_id=product.insurer_id, product_id=product.product_id, uin=product.uin, terms=product.terms,
        policy_type=quote.policy_type, sum_insured_paise=cand.sum_insured_paise, premium_paise=quote.premium_paise,
        gst_included=quote.gst_included, continuity=cand.continuity, member_ages=ages,
        cumulative_bonus_paise=policy.schedule.cumulative_bonus_paise.value or 0)

def build_comparable_terms(rec: Recommendation, candidate_id: str, policy: PolicyRecord, registry: CorpusRegistry) -> ComparableTerms:
    return assemble_comparable_terms(assembly_inputs(rec, candidate_id, policy, registry))
