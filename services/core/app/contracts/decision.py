from enum import StrEnum
from typing import Literal
from app.contracts.common import Model, Paise
from app.contracts.continuity import Action, ContinuityReport, RuleTrace, Unknown

class ConstraintResult(StrEnum):
    pass_ = "pass"
    fail = "fail"
    unknown = "unknown"

class Comparison(StrEnum):
    better = "better"
    worse = "worse"
    same = "same"
    unknown = "unknown"

class Dimension(StrEnum):
    premium = "premium"
    effective_sum_insured = "effective_sum_insured"
    room_rent = "room_rent"
    copay = "copay"
    deductible = "deductible"
    ped_waiting_remaining = "ped_waiting_remaining"
    specific_waiting_remaining = "specific_waiting_remaining"
    restoration = "restoration"
    bonus = "bonus"
    sublimits = "sublimits"
    pre_post_hospitalisation = "pre_post_hospitalisation"
    preferred_hospital_network = "preferred_hospital_network"
    continuity_risk = "continuity_risk"

class DimensionDiff(Model):
    dimension: Dimension
    result: Comparison
    material: bool
    current_display: str
    candidate_display: str
    delta_display: str | None = None
    member_token: str | None = None
    evidence_ids: list[str] = []

class ConstraintEval(Model):
    constraint_id: str
    result: ConstraintResult
    detail: str
    evidence_ids: list[str] = []

class ReasonItem(Model):
    code: str
    text: str
    evidence_ids: list[str] = []

class Candidate(Model):
    candidate_id: str
    action: Action
    product_id: str
    sum_insured_paise: Paise
    quote_id: str | None = None
    premium_paise: Paise | None = None
    eligible: bool
    ineligible_reasons: list[str] = []
    constraints: list[ConstraintEval] = []
    diffs: list[DimensionDiff] = []
    continuity: ContinuityReport
    fixes_material_issues: list[str] = []
    introduces_material_issues: list[str] = []
    qualifies: bool
    verdict_reasons: list[ReasonItem] = []

class Confidence(StrEnum):
    high = "high"
    medium = "medium"
    low = "low"

class Recommendation(Model):
    recommendation_id: str
    policy_id: str
    household_id: str
    action: Action
    chosen_candidate_id: str
    current_issues: list[ReasonItem] = []
    reasons: list[ReasonItem]
    counter_risks: list[ReasonItem] = []
    unknowns: list[Unknown] = []
    confidence: Confidence
    candidates: list[Candidate]
    decision_trace: list[RuleTrace] = []
    explanation: str | None = None
    explanation_source: Literal["llm", "template"] | None = None
    created_at: str
    inputs_hash: str
