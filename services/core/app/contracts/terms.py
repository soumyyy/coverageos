from enum import StrEnum
from typing import Literal
from app.contracts.common import Fact, Model, Paise

class RoomRentKind(StrEnum):
    no_limit = "no_limit"
    any_room = "any_room"
    single_private_ac = "single_private_ac"
    twin_sharing = "twin_sharing"
    general_ward = "general_ward"
    per_day_amount = "per_day_amount"
    percent_of_si = "percent_of_si"

class RoomRentBand(Model):
    si_min_paise: Paise                 # inclusive
    si_max_paise: Paise | None = None   # exclusive; None = unbounded
    kind: RoomRentKind
    per_day_limit_paise: Paise | None = None
    percent_of_si: float | None = None
    icu_percent_of_si: float | None = None

class RoomRentRule(Model):
    bands: list[RoomRentBand]
    proportionate_deduction: bool

class CopayTrigger(StrEnum):
    always = "always"
    entry_age_gte = "entry_age_gte"
    age_gte = "age_gte"
    outside_network = "outside_network"
    zone_mismatch = "zone_mismatch"
    room_category = "room_category"
    late_intimation = "late_intimation"
    optional_opted = "optional_opted"

class CopayRule(Model):
    percent: float
    trigger: CopayTrigger
    threshold_age: int | None = None
    mandatory: bool
    description: str

class DeductibleKind(StrEnum):
    none = "none"
    aggregate = "aggregate"
    per_claim = "per_claim"
    daily = "daily"

class DeductibleOption(Model):
    kind: DeductibleKind
    amounts_paise: list[Paise]
    mandatory: bool

class RestorationTrigger(StrEnum):
    partial_or_full_exhaustion = "partial_or_full_exhaustion"
    full_exhaustion = "full_exhaustion"
    from_second_claim = "from_second_claim"
    first_claim = "first_claim"

class RestorationRule(Model):
    available: bool
    times: int | None = None            # None = unlimited
    percent_of_base_si: float
    trigger: RestorationTrigger | None = None
    same_illness_allowed: bool | None = None

class BonusKind(StrEnum):
    cumulative_bonus = "cumulative_bonus"
    loyalty_bonus = "loyalty_bonus"
    multiplier = "multiplier"
    carry_forward = "carry_forward"
    none = "none"

class BonusRule(Model):
    kind: BonusKind
    percent_per_year: float | None = None
    cap_percent: float | None = None
    regardless_of_claims: bool
    reduction_after_claim_percent: float | None = None

class SublimitCategory(StrEnum):
    cataract = "cataract"
    modern_treatment = "modern_treatment"
    joint_replacement = "joint_replacement"
    other = "other"

class Sublimit(Model):
    category: SublimitCategory
    limit_paise: Paise | None = None
    percent_of_si: float | None = None
    basis: Literal["per_eye", "per_claim", "per_policy_year"]
    si_min_paise: Paise | None = None
    si_max_paise: Paise | None = None
    description: str

class PolicyType(StrEnum):
    individual = "individual"
    floater = "floater"

class PolicyTerms(Model):
    policy_types: Fact[list[PolicyType]]
    room_rent: Fact[RoomRentRule]
    copays: Fact[list[CopayRule]]
    deductible_options: Fact[list[DeductibleOption]]
    initial_waiting_days: Fact[int]
    ped_waiting_months: Fact[int]
    specific_waiting_months: Fact[int]
    restoration: Fact[RestorationRule]
    bonus: Fact[BonusRule]
    sublimits: Fact[list[Sublimit]]
    pre_hospitalisation_days: Fact[int]
    post_hospitalisation_days: Fact[int]
    consumables_covered: Fact[bool]
    zone_of_city: Fact[dict[str, str]]
    day_care_covered: Fact[bool]
    domiciliary_covered: Fact[bool]
    major_exclusions: Fact[list[str]]
    migration_clause: Fact[str]
    portability_clause: Fact[str]
    optional_covers: Fact[list[str]]
    network_note: Fact[str]

TIER_A_FIELDS: tuple[str, ...] = (
    "policy_types", "room_rent", "copays", "deductible_options", "initial_waiting_days",
    "ped_waiting_months", "specific_waiting_months", "restoration", "bonus", "sublimits",
    "pre_hospitalisation_days", "post_hospitalisation_days", "consumables_covered", "zone_of_city",
)
