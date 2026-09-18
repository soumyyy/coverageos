from enum import StrEnum
from typing import Literal
from app.contracts.common import ISODate, Model, Paise

class Action(StrEnum):
    renew = "renew"
    si_change = "si_change"
    migrate = "migrate"
    port = "port"

class CreditType(StrEnum):
    ped_waiting = "ped_waiting"
    specific_waiting = "specific_waiting"
    initial_waiting = "initial_waiting"
    moratorium = "moratorium"
    bonus = "bonus"
    sum_insured = "sum_insured"

class WindowStatus(StrEnum):
    not_applicable = "not_applicable"
    before_window = "before_window"
    open = "open"
    late_insurer_discretion = "late_insurer_discretion"
    closed = "closed"

class RiskLevel(StrEnum):
    low = "low"
    medium = "medium"
    high = "high"

class WaitState(Model):
    required_months: int
    served_months: int
    remaining_months: int

class TrancheState(Model):
    amount_paise: Paise
    since: ISODate
    moratorium_months_served: int
    moratorium_complete: bool
    ped_wait: WaitState
    specific_wait: WaitState

class MemberContinuity(Model):
    member_token: str
    continuous_months: int
    tranches: list[TrancheState]

class Reset(Model):
    credit: CreditType
    member_token: str
    portion_paise: Paise | None = None
    reason: str
    rule_id: str

class Unknown(Model):
    code: str
    description: str
    rule_id: str | None = None
    resolvable_by: Literal["insurer_call", "user_input", "document", "none"]
    member_token: str | None = None

class RuleTrace(Model):
    rule_id: str
    citation: str
    inputs: dict
    output: dict

class ContinuityReport(Model):
    action: Action
    target_product_id: str | None = None
    target_sum_insured_paise: Paise
    as_of: ISODate
    renewal_date: ISODate
    days_to_renewal: int
    portability_window: WindowStatus
    members: list[MemberContinuity]
    credits_carried: list[CreditType]
    resets: list[Reset] = []
    unknowns: list[Unknown] = []
    risk_level: RiskLevel
    trace: list[RuleTrace] = []
