"""ComparableTerms construction (S06 section 3). Pure: no clock, no network."""
from datetime import datetime, timedelta, timezone
from typing import Protocol
from app.contracts.common import Evidence, Model, Paise, SourceType
from app.contracts.continuity import Action, ContinuityReport, CreditType
from app.contracts.corpus import ProductVersion, QuoteSnapshot
from app.contracts.decision import Candidate, Recommendation
from app.contracts.gate import ApprovalSnapshot, ComparableTerms, MemberTerms
from app.contracts.hashing import terms_hash
from app.contracts.memory import PolicyRecord
from app.contracts.terms import CopayRule, CopayTrigger, PolicyTerms, PolicyType, RoomRentRule, Sublimit
from app.contracts.verification import VerificationTask
from app.gate.errors import CandidateNotEligible, PolicyholderNotConfirmed, TermsNotVerified, UnacknowledgedUnknowns
from app.ids import new_id

APPROVAL_TTL = timedelta(hours=72)
GRACE_DAYS = 30
MIN_CONFIRMATION_CONFIDENCE = 0.8
_TS_FORMAT = "%Y-%m-%dT%H:%M:%S.%fZ"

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
    try:
        product, quote = registry.product(cand.product_id), registry.quote(cand.quote_id)
    except KeyError as e:
        raise TermsNotVerified(f"registry has no {e.args[0]}") from None
    if quote.sum_insured_paise != cand.sum_insured_paise:
        raise TermsNotVerified("quote sum insured differs from the candidate")
    ages = {}
    for m in policy.schedule.members:
        if m.age.value is None or m.entry_age.value is None:
            raise TermsNotVerified(f"age or entry age unknown for {m.member_token}")
        ages[m.member_token] = MemberAges(age=m.age.value, entry_age=m.entry_age.value)
    bonus = policy.schedule.cumulative_bonus_paise.value
    if bonus is None and CreditType.bonus in cand.continuity.credits_carried:
        raise TermsNotVerified("cumulative bonus is unknown but the candidate carries the bonus credit")
    return AssemblyInputs(
        action=cand.action, insurer_id=product.insurer_id, product_id=product.product_id, uin=product.uin, terms=product.terms,
        policy_type=quote.policy_type, sum_insured_paise=cand.sum_insured_paise, premium_paise=quote.premium_paise,
        gst_included=quote.gst_included, continuity=cand.continuity, member_ages=ages,
        cumulative_bonus_paise=bonus or 0)

def build_comparable_terms(rec: Recommendation, candidate_id: str, policy: PolicyRecord, registry: CorpusRegistry) -> ComparableTerms:
    return assemble_comparable_terms(assembly_inputs(rec, candidate_id, policy, registry))

def _parse_ts(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)

def approval_expiry(approved_at: str, period_start: str) -> str:
    """approved_at + 72h, and not later than the end of the renewal grace period (period_start + 30 days)."""
    grace_end = datetime.fromisoformat(period_start).replace(tzinfo=timezone.utc) + timedelta(days=GRACE_DAYS, hours=23, minutes=59, seconds=59)
    return min(_parse_ts(approved_at) + APPROVAL_TTL, grace_end).strftime(_TS_FORMAT)

def _confirms(evidence: Evidence, task: VerificationTask | None, rec: Recommendation, candidate_id: str, holder: str) -> bool:
    if evidence.source_type == SourceType.user_input:  # the in-app "confirmed in person" checkbox
        # TRUST BOUNDARY: the gate cannot tell who produced this evidence. The API layer must mint user_input evidence only
        # from the authenticated policyholder's own session, never from a request body. The gate enforces the confidence floor.
        return evidence.confidence >= MIN_CONFIRMATION_CONFIDENCE
    if evidence.source_type != SourceType.household_communication or task is None:
        return False
    return (task.status == "completed" and task.outcome == "confirmed" and task.evidence_id == evidence.id
            and task.recommendation_id == rec.recommendation_id and task.candidate_id == candidate_id
            and task.callee_member_token == holder
            and (task.confidence or 0.0) >= MIN_CONFIRMATION_CONFIDENCE and evidence.confidence >= MIN_CONFIRMATION_CONFIDENCE)

def create_approval(rec: Recommendation, candidate_id: str, approved_by_member_token: str, acknowledged_unknowns: list[str], now: str,
                    policyholder_member_token: str, policyholder_confirmation: Evidence | None, policy: PolicyRecord,
                    registry: CorpusRegistry, *, verification: VerificationTask | None = None,
                    supersedes_approval_id: str | None = None) -> ApprovalSnapshot:
    cand = next((c for c in rec.candidates if c.candidate_id == candidate_id), None)
    if cand is None or not cand.eligible:
        raise CandidateNotEligible(f"candidate {candidate_id} is not eligible: " + "; ".join(cand.ineligible_reasons if cand else ["not found"]))
    missing = sorted({u.code for u in cand.continuity.unknowns} - set(acknowledged_unknowns))
    if missing:
        raise UnacknowledgedUnknowns(missing)
    evidence_id = None
    if approved_by_member_token != policyholder_member_token:
        if policyholder_confirmation is None or not _confirms(policyholder_confirmation, verification, rec, candidate_id, policyholder_member_token):
            raise PolicyholderNotConfirmed(f"{approved_by_member_token} is not the policyholder; a confirmation from {policyholder_member_token} is required")
        evidence_id = policyholder_confirmation.id
    terms = build_comparable_terms(rec, candidate_id, policy, registry)
    return ApprovalSnapshot(
        approval_id=new_id("apr"), recommendation_id=rec.recommendation_id, candidate_id=candidate_id, household_id=rec.household_id,
        terms=terms, terms_hash=terms_hash(terms), acknowledged_unknowns=sorted(set(acknowledged_unknowns)),
        max_payable_paise=terms.premium_paise, approved_by_member_token=approved_by_member_token, approved_at=now,
        expires_at=approval_expiry(now, terms.period_start), supersedes_approval_id=supersedes_approval_id,
        policyholder_confirmation_evidence_id=evidence_id)
