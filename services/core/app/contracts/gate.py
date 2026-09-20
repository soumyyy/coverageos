from enum import StrEnum
from typing import Any, Literal
from app.contracts.common import ISODate, Model, Paise
from app.contracts.continuity import Action, CreditType
from app.contracts.terms import BonusRule, CopayRule, PolicyType, RestorationRule, RoomRentRule, Sublimit

class MemberTerms(Model):
    member_token: str
    copay_percent_effective: float
    ped_waiting_remaining_months: int
    specific_waiting_remaining_months: int

class ComparableTerms(Model):
    action: Action
    insurer_id: str
    product_id: str
    uin: str
    policy_type: PolicyType
    member_tokens: list[str]
    sum_insured_paise: Paise
    cumulative_bonus_paise: Paise
    premium_paise: Paise
    gst_included: bool
    room_rent: RoomRentRule
    copays: list[CopayRule]
    deductible_paise: Paise
    restoration: RestorationRule
    bonus: BonusRule
    sublimits: list[Sublimit]
    members: list[MemberTerms]
    credits_carried: list[CreditType]
    period_start: ISODate

class ApprovalSnapshot(Model):
    approval_id: str
    recommendation_id: str
    candidate_id: str
    household_id: str
    terms: ComparableTerms
    terms_hash: str
    acknowledged_unknowns: list[str] = []
    max_payable_paise: Paise
    approved_by_member_token: str
    approved_at: str
    expires_at: str
    supersedes_approval_id: str | None = None
    policyholder_confirmation_evidence_id: str | None = None

class FinalTerms(Model):
    quote_ref: str
    terms: ComparableTerms
    terms_hash: str
    underwriting_note: str | None = None
    pay_url: str
    source_type: Literal["simulated_insurer"] = "simulated_insurer"
    fetched_at: str

class Severity(StrEnum):
    material = "material"
    informational = "informational"

class Direction(StrEnum):
    worse = "worse"
    better = "better"
    neutral = "neutral"

class TermChange(Model):
    path: str
    approved: Any
    final: Any
    severity: Severity
    direction: Direction
    message: str

class TermDiff(Model):
    matched: bool
    changes: list[TermChange] = []

class GateState(StrEnum):
    approved = "approved"
    consent_pending = "consent_pending"
    mandate_pending = "mandate_pending"
    ready = "ready"
    rechecking = "rechecking"
    matched = "matched"
    paused_terms_changed = "paused_terms_changed"
    paying = "paying"
    paid = "paid"
    payment_failed = "payment_failed"
    memory_updated = "memory_updated"
    reapproval_required = "reapproval_required"
    cancelled = "cancelled"
    expired = "expired"

class Receipt(Model):
    payment_id: str
    pine_order_id: str | None = None
    amount_paise: Paise
    status: Literal["succeeded", "pending", "failed"]
    p3p_receipt: str | None = None
    mode: Literal["sandbox", "mock", "fallback_checkout"]
    created_at: str
    checkout_url: str | None = None
    failure_code: str | None = None

class GateRecord(Model):
    approval: ApprovalSnapshot
    state: GateState
    consent_id: str | None = None
    mandate_id: str | None = None
    last_final_terms: FinalTerms | None = None
    last_diff: TermDiff | None = None
    receipt: Receipt | None = None
    history: list[dict] = []
