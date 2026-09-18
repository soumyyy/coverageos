from enum import StrEnum
from typing import Literal
from app.contracts.common import Fact, ISODate, Model, Paise
from app.contracts.terms import PolicyTerms, PolicyType

class Relationship(StrEnum):
    self_ = "self"
    spouse = "spouse"
    father = "father"
    mother = "mother"
    son = "son"
    daughter = "daughter"
    father_in_law = "father_in_law"
    mother_in_law = "mother_in_law"
    other = "other"

class MoveType(StrEnum):
    fresh = "fresh"
    renewal = "renewal"
    migration = "migration"
    portability = "portability"
    si_enhancement = "si_enhancement"

class ScheduleMember(Model):
    member_token: str
    relationship: Fact[Relationship]
    age: Fact[int]
    sex: Fact[str] | None = None
    entry_age: Fact[int]
    member_since: Fact[ISODate]
    declared_conditions: Fact[list[str]]

class ClaimRecord(Model):
    member_token: str
    date: ISODate
    amount_paise: Paise
    status: Literal["settled", "rejected", "pending"]
    evidence_ids: list[str] = []

class PreviousPolicy(Model):
    insurer_name: str
    product_name: str | None = None
    uin: str | None = None
    period_start: ISODate
    period_end: ISODate
    sum_insured_paise: Paise | None = None
    move_type: MoveType
    evidence_ids: list[str] = []

class PolicySchedule(Model):
    document_id: str
    policy_token: str
    insurer_name: Fact[str]
    product_name: Fact[str]
    uin: Fact[str]
    policy_type: Fact[PolicyType]
    sum_insured_paise: Fact[int]
    cumulative_bonus_paise: Fact[int]
    premium_paise: Fact[int]
    premium_gst_included: Fact[bool]
    period_start: Fact[ISODate]
    period_end: Fact[ISODate]
    first_enrolled: Fact[ISODate]
    city: Fact[str]
    zone: Fact[str]
    members: list[ScheduleMember]
    opted_covers: Fact[list[str]]
    deductible_paise: Fact[int]
    voluntary_copay_percent: Fact[float]
    previous_policies: list[PreviousPolicy] = []
    claims: list[ClaimRecord] = []
    needs_confirmation: list[str] = []

class HardConstraintKind(StrEnum):
    max_annual_premium = "max_annual_premium"
    min_sum_insured = "min_sum_insured"
    no_room_rent_cap = "no_room_rent_cap"
    no_mandatory_copay_for_age_gte = "no_mandatory_copay_for_age_gte"
    preferred_hospital_cashless = "preferred_hospital_cashless"

class HardConstraint(Model):
    id: str
    kind: HardConstraintKind
    params: dict

class Preferences(Model):
    port_min_saving_percent: float = 15.0
    port_min_saving_paise: Paise = 500_000
    prefer_lower_premium: bool = True

class HouseholdMember(Model):
    member_token: str
    relationship_to_manager: Relationship
    age: int
    is_policyholder: bool
    is_manager: bool
    is_insured: bool

class Household(Model):
    household_id: str
    city: str
    persona_id: str | None = None
    members: list[HouseholdMember]
    constraints: list[HardConstraint] = []
    preferences: Preferences = Preferences()

class MatchStatus(StrEnum):
    exact = "exact"
    family_version_mismatch = "family_version_mismatch"
    unmatched = "unmatched"

class SiTranche(Model):
    amount_paise: Paise
    since: ISODate
    source: MoveType

class InsurerSpell(Model):
    insurer_name: str
    product_uin: str | None = None
    start: ISODate
    end: ISODate | None = None
    move_type: MoveType

class MemberContinuityLedger(Model):
    member_token: str
    continuous_since: ISODate
    tranches: list[SiTranche]
    spells: list[InsurerSpell]
    declared_conditions: list[str] = []
    claims: list[ClaimRecord] = []
    evidence_ids: list[str] = []

class PolicyRecord(Model):
    policy_id: str
    household_id: str
    version: int
    product_id: str | None = None
    match_status: MatchStatus
    schedule: PolicySchedule
    resolved_terms: PolicyTerms
    ledgers: list[MemberContinuityLedger]
    renewal_date: ISODate
    status: Literal["active", "superseded", "expired"]
