/* GENERATED from services/core/app/contracts by packages/contracts/scripts/generate.ts. Do not edit by hand; run `make contracts`. */

export type AcknowledgedUnknowns = string[];
export type ApprovalId = string;
export type ApprovedAt = string;
export type ApprovedByMemberToken = string;
export type CandidateId = string;
export type ExpiresAt = string;
export type HouseholdId = string;
export type MaxPayablePaise = number;
export type PolicyholderConfirmationEvidenceId = string | null;
export type RecommendationId = string;
export type SupersedesApprovalId = string | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Action".
 */
export type Action = "renew" | "si_change" | "migrate" | "port";
export type CapPercent = number | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "BonusKind".
 */
export type BonusKind = "cumulative_bonus" | "loyalty_bonus" | "multiplier" | "carry_forward" | "none";
export type PercentPerYear = number | null;
export type ReductionAfterClaimPercent = number | null;
export type RegardlessOfClaims = boolean;
export type Description = string;
export type Mandatory = boolean;
export type Percent = number;
export type ThresholdAge = number | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "CopayTrigger".
 */
export type CopayTrigger =
  | "always"
  | "entry_age_gte"
  | "age_gte"
  | "outside_network"
  | "zone_mismatch"
  | "room_category"
  | "late_intimation"
  | "optional_opted";
export type Copays = CopayRule[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "CreditType".
 */
export type CreditType =
  "ped_waiting" | "specific_waiting" | "initial_waiting" | "moratorium" | "bonus" | "sum_insured";
export type CreditsCarried = CreditType[];
export type CumulativeBonusPaise = number;
export type DeductiblePaise = number;
export type GstIncluded = boolean;
export type InsurerId = string;
export type MemberTokens = string[];
export type CopayPercentEffective = number;
export type MemberToken = string;
export type PedWaitingRemainingMonths = number;
export type SpecificWaitingRemainingMonths = number;
export type Members = MemberTerms[];
export type PeriodStart = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PolicyType".
 */
export type PolicyType = "individual" | "floater";
export type PremiumPaise = number;
export type ProductId = string;
export type Available = boolean;
export type PercentOfBaseSi = number;
export type SameIllnessAllowed = boolean | null;
export type Times = number | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RestorationTrigger".
 */
export type RestorationTrigger = "partial_or_full_exhaustion" | "full_exhaustion" | "from_second_claim" | "first_claim";
export type IcuPercentOfSi = number | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RoomRentKind".
 */
export type RoomRentKind =
  "no_limit" | "any_room" | "single_private_ac" | "twin_sharing" | "general_ward" | "per_day_amount" | "percent_of_si";
export type PerDayLimitPaise = number | null;
export type PercentOfSi = number | null;
export type SiMaxPaise = number | null;
export type SiMinPaise = number;
export type Bands = RoomRentBand[];
export type ProportionateDeduction = boolean;
export type Basis = "per_eye" | "per_claim" | "per_policy_year";
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "SublimitCategory".
 */
export type SublimitCategory = "cataract" | "modern_treatment" | "joint_replacement" | "other";
export type Description1 = string;
export type LimitPaise = number | null;
export type PercentOfSi1 = number | null;
export type SiMaxPaise1 = number | null;
export type SiMinPaise1 = number | null;
export type Sublimits = Sublimit[];
export type SumInsuredPaise = number;
export type Uin = string;
export type TermsHash = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Actor".
 */
export type Actor = "user" | "agent" | "system" | "insurer_sim" | "pine" | "gnani";
export type At = string;
export type AuditId = string;
export type Hash = string;
export type HouseholdId1 = string;
export type PrevHash = string;
export type Seq = number;
export type Summary = string;
export type Type = string;
export type CandidateId1 = string;
export type ConstraintId = string;
export type Detail = string;
export type EvidenceIds = string[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ConstraintResult".
 */
export type ConstraintResult = "pass" | "fail" | "unknown";
export type Constraints = ConstraintEval[];
export type AsOf = string;
export type CreditsCarried1 = CreditType[];
export type DaysToRenewal = number;
export type ContinuousMonths = number;
export type MemberToken1 = string;
export type AmountPaise = number;
export type MoratoriumComplete = boolean;
export type MoratoriumMonthsServed = number;
export type RemainingMonths = number;
export type RequiredMonths = number;
export type ServedMonths = number;
export type Since = string;
export type Tranches = TrancheState[];
export type Members1 = MemberContinuity[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "WindowStatus".
 */
export type WindowStatus = "not_applicable" | "before_window" | "open" | "late_insurer_discretion" | "closed";
export type RenewalDate = string;
export type MemberToken2 = string;
export type PortionPaise = number | null;
export type Reason = string;
export type RuleId = string;
export type Resets = Reset[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RiskLevel".
 */
export type RiskLevel = "low" | "medium" | "high";
export type TargetProductId = string | null;
export type TargetSumInsuredPaise = number;
export type Citation = string;
export type RuleId1 = string;
export type Trace = RuleTrace[];
export type Code = string;
export type Description2 = string;
export type MemberToken3 = string | null;
export type ResolvableBy = "insurer_call" | "user_input" | "document" | "none";
export type RuleId2 = string | null;
export type Unknowns = Unknown[];
export type CandidateDisplay = string;
export type CurrentDisplay = string;
export type DeltaDisplay = string | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Dimension".
 */
export type Dimension =
  | "premium"
  | "effective_sum_insured"
  | "room_rent"
  | "copay"
  | "deductible"
  | "ped_waiting_remaining"
  | "specific_waiting_remaining"
  | "restoration"
  | "bonus"
  | "sublimits"
  | "pre_post_hospitalisation"
  | "preferred_hospital_network"
  | "continuity_risk";
export type EvidenceIds1 = string[];
export type Material = boolean;
export type MemberToken4 = string | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Comparison".
 */
export type Comparison = "better" | "worse" | "same" | "unknown";
export type Diffs = DimensionDiff[];
export type Eligible = boolean;
export type FixesMaterialIssues = string[];
export type IneligibleReasons = string[];
export type IntroducesMaterialIssues = string[];
export type PremiumPaise1 = number | null;
export type ProductId1 = string;
export type Qualifies = boolean;
export type QuoteId = string | null;
export type SumInsuredPaise1 = number;
export type Code1 = string;
export type EvidenceIds2 = string[];
export type Text = string;
export type VerdictReasons = ReasonItem[];
export type CapturedAt = string;
export type Citation1 = string | null;
export type Clause = string | null;
export type Confidence = number;
export type DocumentId = string | null;
export type Excerpt = string | null;
export type ExcerptVerified = boolean;
export type Id = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ExtractionMethod".
 */
export type ExtractionMethod =
  "deterministic_parser" | "llm_extraction" | "human_entry" | "voice_transcript" | "rule_engine" | "ocr_llm";
export type Page = number | null;
export type RuleId3 = string | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "SourceType".
 */
export type SourceType =
  | "user_document"
  | "official_policy_wording"
  | "official_cis"
  | "official_prospectus"
  | "official_brochure"
  | "regulatory_rule"
  | "external_quote"
  | "insurer_communication"
  | "user_input"
  | "agent_inference"
  | "simulated_insurer"
  | "household_communication";
export type FetchedAt = string;
export type PayUrl = string;
export type QuoteRef = string;
export type SourceType1 = "simulated_insurer";
export type TermsHash1 = string;
export type UnderwritingNote = string | null;
export type ConsentId = string | null;
export type History = {
  [k: string]: unknown;
}[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Direction".
 */
export type Direction = "worse" | "better" | "neutral";
export type Message = string;
export type Path = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Severity".
 */
export type Severity = "material" | "informational";
export type Changes = TermChange[];
export type Matched = boolean;
export type MandateId = string | null;
export type AmountPaise1 = number;
export type CheckoutUrl = string | null;
export type CreatedAt = string;
export type FailureCode = string | null;
export type Mode = "sandbox" | "mock" | "fallback_checkout";
export type P3PReceipt = string | null;
export type PaymentId = string;
export type PineOrderId = string | null;
export type Status = "succeeded" | "pending" | "failed";
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "GateState".
 */
export type GateState =
  | "approved"
  | "consent_pending"
  | "mandate_pending"
  | "ready"
  | "rechecking"
  | "matched"
  | "paused_terms_changed"
  | "paying"
  | "paid"
  | "payment_failed"
  | "memory_updated"
  | "reapproval_required"
  | "cancelled"
  | "expired";
export type City = string;
export type Id1 = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "HardConstraintKind".
 */
export type HardConstraintKind =
  | "max_annual_premium"
  | "min_sum_insured"
  | "no_room_rent_cap"
  | "no_mandatory_copay_for_age_gte"
  | "preferred_hospital_cashless";
export type Constraints1 = HardConstraint[];
export type HouseholdId2 = string;
export type Age = number;
export type IsInsured = boolean;
export type IsManager = boolean;
export type IsPolicyholder = boolean;
export type MemberToken5 = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Relationship".
 */
export type Relationship =
  "self" | "spouse" | "father" | "mother" | "son" | "daughter" | "father_in_law" | "mother_in_law" | "other";
export type Members2 = HouseholdMember[];
export type PersonaId = string | null;
export type PortMinSavingPaise = number;
export type PortMinSavingPercent = number;
export type PreferLowerPremium = boolean;
export type Error = {
  [k: string]: unknown;
} | null;
export type JobId = string;
export type Kind = string;
export type ResultRef = string | null;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "JobStatus".
 */
export type JobStatus = "queued" | "running" | "succeeded" | "failed";
export type DocType = "policy_schedule" | "renewal_notice" | "policy_document" | "unknown";
export type DocumentId1 = string;
export type HouseholdId3 = string;
export type Ocr = boolean;
export type Page1 = number;
export type Text1 = string;
export type Pages = PageText[];
export type Action1 = "tokenised" | "redacted" | "generalised";
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PiiCategory".
 */
export type PiiCategory =
  | "person_name"
  | "phone"
  | "email"
  | "policy_number"
  | "address"
  | "pan"
  | "aadhaar"
  | "bank_account"
  | "ifsc"
  | "dob"
  | "signature"
  | "other_identifier";
export type Count = number;
export type Detected = RedactionItem[];
export type DocumentId2 = string;
export type LowConfidenceSpans = number;
export type ResidualScanPassed = boolean;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RetainedCategory".
 */
export type RetainedCategory =
  | "age"
  | "relationship"
  | "sex"
  | "city"
  | "sum_insured"
  | "premium"
  | "policy_dates"
  | "declared_condition_category"
  | "claims_metadata"
  | "tenure";
export type Retained = RetainedCategory[];
export type Tokens = string[];
export type CapturedAt1 = string;
export type Cashless = boolean;
export type HospitalName = string;
export type InsurerId1 = string;
export type Pincode = string;
export type SourceUrl = string;
export type HouseholdId4 = string;
export type AmountPaise2 = number;
export type Date = string;
export type EvidenceIds3 = string[];
export type MemberToken6 = string;
export type Status1 = "settled" | "rejected" | "pending";
export type Claims = ClaimRecord[];
export type ContinuousSince = string;
export type DeclaredConditions = string[];
export type EvidenceIds4 = string[];
export type MemberToken7 = string;
export type End = string | null;
export type InsurerName = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "MoveType".
 */
export type MoveType = "fresh" | "renewal" | "migration" | "portability" | "si_enhancement";
export type ProductUin = string | null;
export type Start = string;
export type Spells = InsurerSpell[];
export type AmountPaise3 = number;
export type Since1 = string;
export type Tranches1 = SiTranche[];
export type Ledgers = MemberContinuityLedger[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "MatchStatus".
 */
export type MatchStatus = "exact" | "family_version_mismatch" | "unmatched";
export type PolicyId = string;
export type ProductId2 = string | null;
export type RenewalDate1 = string;
export type EvidenceIds5 = string[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "FactStatus".
 */
export type FactStatus = "known" | "unknown" | "not_applicable";
export type VerifiedByHuman = boolean;
export type EvidenceIds6 = string[];
export type Value = boolean | null;
export type VerifiedByHuman1 = boolean;
export type EvidenceIds7 = string[];
export type Value1 = CopayRule[] | null;
export type VerifiedByHuman2 = boolean;
export type EvidenceIds8 = string[];
export type Value2 = DeductibleOption[] | null;
export type AmountsPaise = number[];
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "DeductibleKind".
 */
export type DeductibleKind = "none" | "aggregate" | "per_claim" | "daily";
export type Mandatory1 = boolean;
export type VerifiedByHuman3 = boolean;
export type EvidenceIds9 = string[];
export type Value3 = number | null;
export type VerifiedByHuman4 = boolean;
export type EvidenceIds10 = string[];
export type Value4 = string[] | null;
export type VerifiedByHuman5 = boolean;
export type EvidenceIds11 = string[];
export type Value5 = string | null;
export type VerifiedByHuman6 = boolean;
export type EvidenceIds12 = string[];
export type Value6 = PolicyType[] | null;
export type VerifiedByHuman7 = boolean;
export type EvidenceIds13 = string[];
export type VerifiedByHuman8 = boolean;
export type EvidenceIds14 = string[];
export type VerifiedByHuman9 = boolean;
export type EvidenceIds15 = string[];
export type Value7 = Sublimit[] | null;
export type VerifiedByHuman10 = boolean;
export type EvidenceIds16 = string[];
export type Value8 = {
  [k: string]: string;
} | null;
export type VerifiedByHuman11 = boolean;
export type Claims1 = ClaimRecord[];
export type DocumentId3 = string;
export type EvidenceIds17 = string[];
export type Value9 = string | null;
export type VerifiedByHuman12 = boolean;
export type MemberToken8 = string;
export type EvidenceIds18 = string[];
export type VerifiedByHuman13 = boolean;
export type Members3 = ScheduleMember[];
export type NeedsConfirmation = string[];
export type PolicyToken = string;
export type EvidenceIds19 = string[];
export type VerifiedByHuman14 = boolean;
export type EvidenceIds20 = string[];
export type InsurerName1 = string;
export type PeriodEnd = string;
export type PeriodStart1 = string;
export type ProductName = string | null;
export type SumInsuredPaise2 = number | null;
export type Uin1 = string | null;
export type PreviousPolicies = PreviousPolicy[];
export type EvidenceIds21 = string[];
export type Value10 = number | null;
export type VerifiedByHuman15 = boolean;
export type Status2 = "active" | "superseded" | "expired";
export type Version = number;
export type DocId = string;
export type FetchedAt1 = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "DocumentKind".
 */
export type DocumentKind = "wording" | "cis" | "prospectus" | "brochure";
export type Pages1 = number;
export type Path1 = string;
export type Sha256 = string;
export type UinInPdf = string | null;
export type Url = string;
export type Documents = CorpusDocument[];
export type EffectiveFrom = string | null;
export type InsurerId2 = string;
export type InsurerName2 = string;
export type ProductFamilyId = string;
export type ProductId3 = string;
export type ProductName1 = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ProductStatus".
 */
export type ProductStatus = "on_offer" | "withdrawn" | "unknown";
export type TierAVerified = boolean;
export type Uin2 = string;
export type VerifiedAt = string | null;
export type VerifiedBy = string | null;
export type VersionLabel = string | null;
export type CapturedAt2 = string;
export type CapturedBy = string;
export type City1 = string;
export type DeductiblePaise1 = number | null;
export type GstIncluded1 = boolean;
export type Age1 = number;
export type MemberToken9 = string;
export type Relationship1 = string;
export type Members4 = QuoteMember[];
export type OptedCovers = string[];
export type PersonaId1 = string;
export type PremiumPaise2 = number;
export type ProductId4 = string;
export type QuoteId1 = string;
export type ScreenshotPath = string;
export type Source = "official_insurer_quote";
export type SourceUrl1 = string;
export type SumInsuredPaise3 = number;
export type Uin3 = string;
export type ValidUntil = string | null;
export type Zone = string | null;
export type Candidates = Candidate[];
export type ChosenCandidateId = string;
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Confidence".
 */
export type Confidence1 = "high" | "medium" | "low";
export type CounterRisks = ReasonItem[];
export type CreatedAt1 = string;
export type CurrentIssues = ReasonItem[];
export type DecisionTrace = RuleTrace[];
export type Explanation = string | null;
export type ExplanationSource = ("llm" | "template") | null;
export type HouseholdId5 = string;
export type InputsHash = string;
export type PolicyId1 = string;
export type Reasons = ReasonItem[];
export type RecommendationId1 = string;
export type Unknowns1 = Unknown[];
export type ApprovalId1 = string | null;
export type CalleeMemberToken = string;
export type CandidateId2 = string | null;
export type Channel = "gnani_outbound_call" | "gnani_browser_session" | "fake";
export type Confidence2 = number | null;
export type EvidenceId = string | null;
export type HouseholdId6 = string;
export type Language = "hi-IN" | "en-IN";
export type Outcome = ("confirmed" | "declined" | "unclear" | "no_answer") | null;
export type Purpose = "household_confirmation" | "pause_notice";
export type RecommendationId2 = string | null;
export type Script = string;
export type SimulatedCounterparty = boolean;
export type Status3 = "pending" | "calling" | "completed" | "failed";
export type TranscriptRef = string | null;
export type VerificationId = string;

export interface CoverageOSContracts {
  ApprovalSnapshot?: ApprovalSnapshot;
  AuditEvent?: AuditEvent;
  Candidate?: Candidate;
  ComparableTerms?: ComparableTerms;
  ContinuityReport?: ContinuityReport;
  Evidence?: Evidence;
  FinalTerms?: FinalTerms;
  GateRecord?: GateRecord;
  Household?: Household;
  Job?: Job;
  MaskedDocument?: MaskedDocument;
  NetworkHospital?: NetworkHospital;
  PolicyRecord?: PolicyRecord;
  PolicySchedule?: PolicySchedule;
  PolicyTerms?: PolicyTerms;
  ProductVersion?: ProductVersion;
  QuoteSnapshot?: QuoteSnapshot;
  Receipt?: Receipt;
  Recommendation?: Recommendation;
  RedactionReport?: RedactionReport;
  TermDiff?: TermDiff;
  VerificationTask?: VerificationTask;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ApprovalSnapshot".
 */
export interface ApprovalSnapshot {
  acknowledged_unknowns?: AcknowledgedUnknowns;
  approval_id: ApprovalId;
  approved_at: ApprovedAt;
  approved_by_member_token: ApprovedByMemberToken;
  candidate_id: CandidateId;
  expires_at: ExpiresAt;
  household_id: HouseholdId;
  max_payable_paise: MaxPayablePaise;
  policyholder_confirmation_evidence_id?: PolicyholderConfirmationEvidenceId;
  recommendation_id: RecommendationId;
  supersedes_approval_id?: SupersedesApprovalId;
  terms: ComparableTerms;
  terms_hash: TermsHash;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ComparableTerms".
 */
export interface ComparableTerms {
  action: Action;
  bonus: BonusRule;
  copays: Copays;
  credits_carried: CreditsCarried;
  cumulative_bonus_paise: CumulativeBonusPaise;
  deductible_paise: DeductiblePaise;
  gst_included: GstIncluded;
  insurer_id: InsurerId;
  member_tokens: MemberTokens;
  members: Members;
  period_start: PeriodStart;
  policy_type: PolicyType;
  premium_paise: PremiumPaise;
  product_id: ProductId;
  restoration: RestorationRule;
  room_rent: RoomRentRule;
  sublimits: Sublimits;
  sum_insured_paise: SumInsuredPaise;
  uin: Uin;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "BonusRule".
 */
export interface BonusRule {
  cap_percent?: CapPercent;
  kind: BonusKind;
  percent_per_year?: PercentPerYear;
  reduction_after_claim_percent?: ReductionAfterClaimPercent;
  regardless_of_claims: RegardlessOfClaims;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "CopayRule".
 */
export interface CopayRule {
  description: Description;
  mandatory: Mandatory;
  percent: Percent;
  threshold_age?: ThresholdAge;
  trigger: CopayTrigger;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "MemberTerms".
 */
export interface MemberTerms {
  copay_percent_effective: CopayPercentEffective;
  member_token: MemberToken;
  ped_waiting_remaining_months: PedWaitingRemainingMonths;
  specific_waiting_remaining_months: SpecificWaitingRemainingMonths;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RestorationRule".
 */
export interface RestorationRule {
  available: Available;
  percent_of_base_si: PercentOfBaseSi;
  same_illness_allowed?: SameIllnessAllowed;
  times?: Times;
  trigger?: RestorationTrigger | null;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RoomRentRule".
 */
export interface RoomRentRule {
  bands: Bands;
  proportionate_deduction: ProportionateDeduction;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RoomRentBand".
 */
export interface RoomRentBand {
  icu_percent_of_si?: IcuPercentOfSi;
  kind: RoomRentKind;
  per_day_limit_paise?: PerDayLimitPaise;
  percent_of_si?: PercentOfSi;
  si_max_paise?: SiMaxPaise;
  si_min_paise: SiMinPaise;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Sublimit".
 */
export interface Sublimit {
  basis: Basis;
  category: SublimitCategory;
  description: Description1;
  limit_paise?: LimitPaise;
  percent_of_si?: PercentOfSi1;
  si_max_paise?: SiMaxPaise1;
  si_min_paise?: SiMinPaise1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "AuditEvent".
 */
export interface AuditEvent {
  actor: Actor;
  at: At;
  audit_id: AuditId;
  data: Data;
  hash: Hash;
  household_id: HouseholdId1;
  prev_hash: PrevHash;
  seq: Seq;
  summary: Summary;
  type: Type;
}
export interface Data {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Candidate".
 */
export interface Candidate {
  action: Action;
  candidate_id: CandidateId1;
  constraints?: Constraints;
  continuity: ContinuityReport;
  diffs?: Diffs;
  eligible: Eligible;
  fixes_material_issues?: FixesMaterialIssues;
  ineligible_reasons?: IneligibleReasons;
  introduces_material_issues?: IntroducesMaterialIssues;
  premium_paise?: PremiumPaise1;
  product_id: ProductId1;
  qualifies: Qualifies;
  quote_id?: QuoteId;
  sum_insured_paise: SumInsuredPaise1;
  verdict_reasons?: VerdictReasons;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ConstraintEval".
 */
export interface ConstraintEval {
  constraint_id: ConstraintId;
  detail: Detail;
  evidence_ids?: EvidenceIds;
  result: ConstraintResult;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ContinuityReport".
 */
export interface ContinuityReport {
  action: Action;
  as_of: AsOf;
  credits_carried: CreditsCarried1;
  days_to_renewal: DaysToRenewal;
  members: Members1;
  portability_window: WindowStatus;
  renewal_date: RenewalDate;
  resets?: Resets;
  risk_level: RiskLevel;
  target_product_id?: TargetProductId;
  target_sum_insured_paise: TargetSumInsuredPaise;
  trace?: Trace;
  unknowns?: Unknowns;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "MemberContinuity".
 */
export interface MemberContinuity {
  continuous_months: ContinuousMonths;
  member_token: MemberToken1;
  tranches: Tranches;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "TrancheState".
 */
export interface TrancheState {
  amount_paise: AmountPaise;
  moratorium_complete: MoratoriumComplete;
  moratorium_months_served: MoratoriumMonthsServed;
  ped_wait: WaitState;
  since: Since;
  specific_wait: WaitState;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "WaitState".
 */
export interface WaitState {
  remaining_months: RemainingMonths;
  required_months: RequiredMonths;
  served_months: ServedMonths;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Reset".
 */
export interface Reset {
  credit: CreditType;
  member_token: MemberToken2;
  portion_paise?: PortionPaise;
  reason: Reason;
  rule_id: RuleId;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RuleTrace".
 */
export interface RuleTrace {
  citation: Citation;
  inputs: Inputs;
  output: Output;
  rule_id: RuleId1;
}
export interface Inputs {
  [k: string]: unknown;
}
export interface Output {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Unknown".
 */
export interface Unknown {
  code: Code;
  description: Description2;
  member_token?: MemberToken3;
  resolvable_by: ResolvableBy;
  rule_id?: RuleId2;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "DimensionDiff".
 */
export interface DimensionDiff {
  candidate_display: CandidateDisplay;
  current_display: CurrentDisplay;
  delta_display?: DeltaDisplay;
  dimension: Dimension;
  evidence_ids?: EvidenceIds1;
  material: Material;
  member_token?: MemberToken4;
  result: Comparison;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ReasonItem".
 */
export interface ReasonItem {
  code: Code1;
  evidence_ids?: EvidenceIds2;
  text: Text;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Evidence".
 */
export interface Evidence {
  captured_at: CapturedAt;
  citation?: Citation1;
  clause?: Clause;
  confidence: Confidence;
  document_id?: DocumentId;
  excerpt?: Excerpt;
  excerpt_verified?: ExcerptVerified;
  id: Id;
  method: ExtractionMethod;
  page?: Page;
  rule_id?: RuleId3;
  source_type: SourceType;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "FinalTerms".
 */
export interface FinalTerms {
  fetched_at: FetchedAt;
  pay_url: PayUrl;
  quote_ref: QuoteRef;
  source_type?: SourceType1;
  terms: ComparableTerms;
  terms_hash: TermsHash1;
  underwriting_note?: UnderwritingNote;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "GateRecord".
 */
export interface GateRecord {
  approval: ApprovalSnapshot;
  consent_id?: ConsentId;
  history?: History;
  last_diff?: TermDiff | null;
  last_final_terms?: FinalTerms | null;
  mandate_id?: MandateId;
  receipt?: Receipt | null;
  state: GateState;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "TermDiff".
 */
export interface TermDiff {
  changes?: Changes;
  matched: Matched;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "TermChange".
 */
export interface TermChange {
  approved: Approved;
  direction: Direction;
  final: Final;
  message: Message;
  path: Path;
  severity: Severity;
}
export interface Approved {
  [k: string]: unknown;
}
export interface Final {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Receipt".
 */
export interface Receipt {
  amount_paise: AmountPaise1;
  checkout_url?: CheckoutUrl;
  created_at: CreatedAt;
  failure_code?: FailureCode;
  mode: Mode;
  p3p_receipt?: P3PReceipt;
  payment_id: PaymentId;
  pine_order_id?: PineOrderId;
  status: Status;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Household".
 */
export interface Household {
  city: City;
  constraints?: Constraints1;
  household_id: HouseholdId2;
  members: Members2;
  persona_id?: PersonaId;
  preferences?: Preferences;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "HardConstraint".
 */
export interface HardConstraint {
  id: Id1;
  kind: HardConstraintKind;
  params: Params;
}
export interface Params {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "HouseholdMember".
 */
export interface HouseholdMember {
  age: Age;
  is_insured: IsInsured;
  is_manager: IsManager;
  is_policyholder: IsPolicyholder;
  member_token: MemberToken5;
  relationship_to_manager: Relationship;
}
export interface Preferences {
  port_min_saving_paise?: PortMinSavingPaise;
  port_min_saving_percent?: PortMinSavingPercent;
  prefer_lower_premium?: PreferLowerPremium;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Job".
 */
export interface Job {
  error?: Error;
  job_id: JobId;
  kind: Kind;
  result_ref?: ResultRef;
  status: JobStatus;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "MaskedDocument".
 */
export interface MaskedDocument {
  doc_type: DocType;
  document_id: DocumentId1;
  household_id: HouseholdId3;
  pages: Pages;
  report: RedactionReport;
  tokens: Tokens;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PageText".
 */
export interface PageText {
  ocr: Ocr;
  page: Page1;
  text: Text1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RedactionReport".
 */
export interface RedactionReport {
  detected: Detected;
  document_id: DocumentId2;
  low_confidence_spans: LowConfidenceSpans;
  residual_scan_passed: ResidualScanPassed;
  retained: Retained;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "RedactionItem".
 */
export interface RedactionItem {
  action: Action1;
  category: PiiCategory;
  count: Count;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "NetworkHospital".
 */
export interface NetworkHospital {
  captured_at: CapturedAt1;
  cashless: Cashless;
  hospital_name: HospitalName;
  insurer_id: InsurerId1;
  pincode: Pincode;
  source_url: SourceUrl;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PolicyRecord".
 */
export interface PolicyRecord {
  household_id: HouseholdId4;
  ledgers: Ledgers;
  match_status: MatchStatus;
  policy_id: PolicyId;
  product_id?: ProductId2;
  renewal_date: RenewalDate1;
  resolved_terms: PolicyTerms;
  schedule: PolicySchedule;
  status: Status2;
  version: Version;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "MemberContinuityLedger".
 */
export interface MemberContinuityLedger {
  claims?: Claims;
  continuous_since: ContinuousSince;
  declared_conditions?: DeclaredConditions;
  evidence_ids?: EvidenceIds4;
  member_token: MemberToken7;
  spells: Spells;
  tranches: Tranches1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ClaimRecord".
 */
export interface ClaimRecord {
  amount_paise: AmountPaise2;
  date: Date;
  evidence_ids?: EvidenceIds3;
  member_token: MemberToken6;
  status: Status1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "InsurerSpell".
 */
export interface InsurerSpell {
  end?: End;
  insurer_name: InsurerName;
  move_type: MoveType;
  product_uin?: ProductUin;
  start: Start;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "SiTranche".
 */
export interface SiTranche {
  amount_paise: AmountPaise3;
  since: Since1;
  source: MoveType;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PolicyTerms".
 */
export interface PolicyTerms {
  bonus: FactBonusRule;
  consumables_covered: FactBool;
  copays: FactListCopayRule;
  day_care_covered: FactBool;
  deductible_options: FactListDeductibleOption;
  domiciliary_covered: FactBool;
  initial_waiting_days: FactInt;
  major_exclusions: FactListStr;
  migration_clause: FactStr;
  network_note: FactStr;
  optional_covers: FactListStr;
  ped_waiting_months: FactInt;
  policy_types: FactListPolicyType;
  portability_clause: FactStr;
  post_hospitalisation_days: FactInt;
  pre_hospitalisation_days: FactInt;
  restoration: FactRestorationRule;
  room_rent: FactRoomRentRule;
  specific_waiting_months: FactInt;
  sublimits: FactListSublimit;
  zone_of_city: FactDictStrStr;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_BonusRule_".
 */
export interface FactBonusRule {
  evidence_ids?: EvidenceIds5;
  status: FactStatus;
  value?: BonusRule | null;
  verified_by_human?: VerifiedByHuman;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_bool_".
 */
export interface FactBool {
  evidence_ids?: EvidenceIds6;
  status: FactStatus;
  value?: Value;
  verified_by_human?: VerifiedByHuman1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_list_CopayRule__".
 */
export interface FactListCopayRule {
  evidence_ids?: EvidenceIds7;
  status: FactStatus;
  value?: Value1;
  verified_by_human?: VerifiedByHuman2;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_list_DeductibleOption__".
 */
export interface FactListDeductibleOption {
  evidence_ids?: EvidenceIds8;
  status: FactStatus;
  value?: Value2;
  verified_by_human?: VerifiedByHuman3;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "DeductibleOption".
 */
export interface DeductibleOption {
  amounts_paise: AmountsPaise;
  kind: DeductibleKind;
  mandatory: Mandatory1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_int_".
 */
export interface FactInt {
  evidence_ids?: EvidenceIds9;
  status: FactStatus;
  value?: Value3;
  verified_by_human?: VerifiedByHuman4;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_list_str__".
 */
export interface FactListStr {
  evidence_ids?: EvidenceIds10;
  status: FactStatus;
  value?: Value4;
  verified_by_human?: VerifiedByHuman5;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_str_".
 */
export interface FactStr {
  evidence_ids?: EvidenceIds11;
  status: FactStatus;
  value?: Value5;
  verified_by_human?: VerifiedByHuman6;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_list_PolicyType__".
 */
export interface FactListPolicyType {
  evidence_ids?: EvidenceIds12;
  status: FactStatus;
  value?: Value6;
  verified_by_human?: VerifiedByHuman7;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_RestorationRule_".
 */
export interface FactRestorationRule {
  evidence_ids?: EvidenceIds13;
  status: FactStatus;
  value?: RestorationRule | null;
  verified_by_human?: VerifiedByHuman8;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_RoomRentRule_".
 */
export interface FactRoomRentRule {
  evidence_ids?: EvidenceIds14;
  status: FactStatus;
  value?: RoomRentRule | null;
  verified_by_human?: VerifiedByHuman9;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_list_Sublimit__".
 */
export interface FactListSublimit {
  evidence_ids?: EvidenceIds15;
  status: FactStatus;
  value?: Value7;
  verified_by_human?: VerifiedByHuman10;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_dict_str__str__".
 */
export interface FactDictStrStr {
  evidence_ids?: EvidenceIds16;
  status: FactStatus;
  value?: Value8;
  verified_by_human?: VerifiedByHuman11;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PolicySchedule".
 */
export interface PolicySchedule {
  city: FactStr;
  claims?: Claims1;
  cumulative_bonus_paise: FactInt;
  deductible_paise: FactInt;
  document_id: DocumentId3;
  first_enrolled: FactAnnotatedStrFieldInfoAnnotationNoneTypeRequiredTrueMetadata_PydanticGeneralMetadataPatternD4D2D2$;
  insurer_name: FactStr;
  members: Members3;
  needs_confirmation?: NeedsConfirmation;
  opted_covers: FactListStr;
  period_end: FactAnnotatedStrFieldInfoAnnotationNoneTypeRequiredTrueMetadata_PydanticGeneralMetadataPatternD4D2D2$;
  period_start: FactAnnotatedStrFieldInfoAnnotationNoneTypeRequiredTrueMetadata_PydanticGeneralMetadataPatternD4D2D2$;
  policy_token: PolicyToken;
  policy_type: FactPolicyType;
  premium_gst_included: FactBool;
  premium_paise: FactInt;
  previous_policies?: PreviousPolicies;
  product_name: FactStr;
  sum_insured_paise: FactInt;
  uin: FactStr;
  voluntary_copay_percent: FactFloat;
  zone: FactStr;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_Annotated_str__FieldInfo_annotation_NoneType__required_True__metadata___PydanticGeneralMetadata_pattern_____d_4_-__d_2_-__d_2________".
 */
export interface FactAnnotatedStrFieldInfoAnnotationNoneTypeRequiredTrueMetadata_PydanticGeneralMetadataPatternD4D2D2$ {
  evidence_ids?: EvidenceIds17;
  status: FactStatus;
  value?: Value9;
  verified_by_human?: VerifiedByHuman12;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ScheduleMember".
 */
export interface ScheduleMember {
  age: FactInt;
  declared_conditions: FactListStr;
  entry_age: FactInt;
  member_since: FactAnnotatedStrFieldInfoAnnotationNoneTypeRequiredTrueMetadata_PydanticGeneralMetadataPatternD4D2D2$;
  member_token: MemberToken8;
  relationship: FactRelationship;
  sex?: FactStr | null;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_Relationship_".
 */
export interface FactRelationship {
  evidence_ids?: EvidenceIds18;
  status: FactStatus;
  value?: Relationship | null;
  verified_by_human?: VerifiedByHuman13;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_PolicyType_".
 */
export interface FactPolicyType {
  evidence_ids?: EvidenceIds19;
  status: FactStatus;
  value?: PolicyType | null;
  verified_by_human?: VerifiedByHuman14;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "PreviousPolicy".
 */
export interface PreviousPolicy {
  evidence_ids?: EvidenceIds20;
  insurer_name: InsurerName1;
  move_type: MoveType;
  period_end: PeriodEnd;
  period_start: PeriodStart1;
  product_name?: ProductName;
  sum_insured_paise?: SumInsuredPaise2;
  uin?: Uin1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Fact_float_".
 */
export interface FactFloat {
  evidence_ids?: EvidenceIds21;
  status: FactStatus;
  value?: Value10;
  verified_by_human?: VerifiedByHuman15;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "ProductVersion".
 */
export interface ProductVersion {
  documents: Documents;
  effective_from?: EffectiveFrom;
  insurer_id: InsurerId2;
  insurer_name: InsurerName2;
  product_family_id: ProductFamilyId;
  product_id: ProductId3;
  product_name: ProductName1;
  status: ProductStatus;
  terms: PolicyTerms;
  tier_a_verified: TierAVerified;
  uin: Uin2;
  verified_at?: VerifiedAt;
  verified_by?: VerifiedBy;
  version_label?: VersionLabel;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "CorpusDocument".
 */
export interface CorpusDocument {
  doc_id: DocId;
  fetched_at: FetchedAt1;
  kind: DocumentKind;
  pages: Pages1;
  path: Path1;
  sha256: Sha256;
  uin_in_pdf?: UinInPdf;
  url: Url;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "QuoteSnapshot".
 */
export interface QuoteSnapshot {
  captured_at: CapturedAt2;
  captured_by: CapturedBy;
  city: City1;
  deductible_paise?: DeductiblePaise1;
  gst_included: GstIncluded1;
  members: Members4;
  opted_covers?: OptedCovers;
  persona_id: PersonaId1;
  policy_type: PolicyType;
  premium_paise: PremiumPaise2;
  product_id: ProductId4;
  quote_id: QuoteId1;
  screenshot_path: ScreenshotPath;
  source?: Source;
  source_url: SourceUrl1;
  sum_insured_paise: SumInsuredPaise3;
  uin: Uin3;
  valid_until?: ValidUntil;
  zone?: Zone;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "QuoteMember".
 */
export interface QuoteMember {
  age: Age1;
  member_token: MemberToken9;
  relationship: Relationship1;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Recommendation".
 */
export interface Recommendation {
  action: Action;
  candidates: Candidates;
  chosen_candidate_id: ChosenCandidateId;
  confidence: Confidence1;
  counter_risks?: CounterRisks;
  created_at: CreatedAt1;
  current_issues?: CurrentIssues;
  decision_trace?: DecisionTrace;
  explanation?: Explanation;
  explanation_source?: ExplanationSource;
  household_id: HouseholdId5;
  inputs_hash: InputsHash;
  policy_id: PolicyId1;
  reasons: Reasons;
  recommendation_id: RecommendationId1;
  unknowns?: Unknowns1;
}
/**
 * A household voice confirmation (S11 after R1), not an insurer call.
 *
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "VerificationTask".
 */
export interface VerificationTask {
  approval_id?: ApprovalId1;
  callee_member_token: CalleeMemberToken;
  candidate_id?: CandidateId2;
  channel: Channel;
  confidence?: Confidence2;
  evidence_id?: EvidenceId;
  household_id: HouseholdId6;
  language: Language;
  outcome?: Outcome;
  purpose: Purpose;
  recommendation_id?: RecommendationId2;
  script: Script;
  simulated_counterparty: SimulatedCounterparty;
  status: Status3;
  transcript_ref?: TranscriptRef;
  verification_id: VerificationId;
}
/**
 * This interface was referenced by `CoverageOSContracts`'s JSON-Schema
 * via the `definition` "Preferences".
 */
export interface Preferences1 {
  port_min_saving_paise?: PortMinSavingPaise;
  port_min_saving_percent?: PortMinSavingPercent;
  prefer_lower_premium?: PreferLowerPremium;
}
