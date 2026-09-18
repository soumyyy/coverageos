"""Deterministic example instances for tests and fixtures. No randomness, no real people."""
from typing import Callable, Literal
from pydantic import BaseModel
from app.contracts.common import Evidence, ExtractionMethod, Fact, FactStatus, SourceType, lakh
from app.contracts.terms import (
    BonusKind, BonusRule, CopayRule, CopayTrigger, DeductibleKind, DeductibleOption, PolicyTerms, PolicyType,
    RestorationRule, RestorationTrigger, RoomRentBand, RoomRentKind, RoomRentRule, Sublimit, SublimitCategory,
)
from app.contracts.corpus import CorpusDocument, DocumentKind, NetworkHospital, ProductStatus, ProductVersion, QuoteMember, QuoteSnapshot
from app.contracts.privacy import MaskedDocument, PageText, PiiCategory, RedactionItem, RedactionReport, RetainedCategory
from app.contracts.memory import (
    ClaimRecord, HardConstraint, HardConstraintKind, Household, HouseholdMember, InsurerSpell, MatchStatus,
    MemberContinuityLedger, MoveType, PolicyRecord, PolicySchedule, Preferences, Relationship, ScheduleMember, SiTranche,
)
from app.contracts.continuity import (
    Action, ContinuityReport, CreditType, MemberContinuity, Reset, RiskLevel, TrancheState, Unknown, WaitState, WindowStatus,
)
from app.contracts.decision import (
    Candidate, Comparison, Confidence, ConstraintEval, ConstraintResult, Dimension, DimensionDiff, ReasonItem, Recommendation,
)
from app.contracts.gate import (
    ApprovalSnapshot, ComparableTerms, Direction, FinalTerms, GateRecord, GateState, MemberTerms, Receipt, Severity, TermChange, TermDiff,
)
from app.contracts.audit import Actor, AuditEvent, Job, JobStatus
from app.contracts.verification import VerificationTask

TS = "2026-09-17T10:00:00.000000Z"

def evidence(ev_id: str = "ev_TEST_0001", source: SourceType = SourceType.official_cis, page: int | None = 3) -> Evidence:
    return Evidence(id=ev_id, source_type=source, document_id="test-legacy:cis", page=page, clause="II.13",
                    excerpt="Synthetic excerpt for tests.", excerpt_verified=True,
                    method=ExtractionMethod.human_entry, confidence=1.0, captured_at=TS)

def known(value, ev: str = "ev_TEST_0001") -> Fact:
    return Fact(value=value, status=FactStatus.known, evidence_ids=[ev], verified_by_human=True)

def _tier_b() -> dict:
    return dict(
        day_care_covered=known(True), domiciliary_covered=known(True),
        major_exclusions=known(["Cosmetic treatment"]), migration_clause=known("Migration as per IRDAI norms."),
        portability_clause=known("Portability as per IRDAI norms."), optional_covers=known([]),
        network_note=known("Cashless at network hospitals."),
    )

def terms_legacy() -> PolicyTerms:
    return PolicyTerms(
        policy_types=known([PolicyType.floater]),
        room_rent=known(RoomRentRule(proportionate_deduction=True, bands=[
            RoomRentBand(si_min_paise=0, si_max_paise=lakh(3), kind=RoomRentKind.per_day_amount, per_day_limit_paise=200_000),
            RoomRentBand(si_min_paise=lakh(3), si_max_paise=lakh(10), kind=RoomRentKind.per_day_amount, per_day_limit_paise=500_000),
            RoomRentBand(si_min_paise=lakh(10), si_max_paise=None, kind=RoomRentKind.single_private_ac),
        ])),
        copays=known([CopayRule(percent=20, trigger=CopayTrigger.entry_age_gte, threshold_age=61, mandatory=True,
                                description="20% co-pay if entry age 61 or above")]),
        deductible_options=known([DeductibleOption(kind=DeductibleKind.none, amounts_paise=[], mandatory=False)]),
        initial_waiting_days=known(30), ped_waiting_months=known(36), specific_waiting_months=known(24),
        restoration=known(RestorationRule(available=True, times=3, percent_of_base_si=100,
                                          trigger=RestorationTrigger.partial_or_full_exhaustion, same_illness_allowed=False)),
        bonus=known(BonusRule(kind=BonusKind.loyalty_bonus, percent_per_year=10, cap_percent=100, regardless_of_claims=False)),
        sublimits=known([Sublimit(category=SublimitCategory.cataract, limit_paise=4_000_000, basis="per_eye",
                                  si_min_paise=lakh(3), si_max_paise=lakh(10), description="Cataract ₹40,000 per eye")]),
        pre_hospitalisation_days=known(30), post_hospitalisation_days=known(60), consumables_covered=known(False),
        zone_of_city=known({"mumbai": "Zone B"}), **_tier_b(),
    )

def terms_flagship() -> PolicyTerms:
    return PolicyTerms(
        policy_types=known([PolicyType.individual, PolicyType.floater]),
        room_rent=known(RoomRentRule(proportionate_deduction=False, bands=[
            RoomRentBand(si_min_paise=0, si_max_paise=None, kind=RoomRentKind.any_room)])),
        copays=known([]),
        deductible_options=known([DeductibleOption(kind=DeductibleKind.aggregate, amounts_paise=[1_000_000, 2_500_000], mandatory=False)]),
        initial_waiting_days=known(30), ped_waiting_months=known(36), specific_waiting_months=known(24),
        restoration=known(RestorationRule(available=True, times=None, percent_of_base_si=100,
                                          trigger=RestorationTrigger.partial_or_full_exhaustion, same_illness_allowed=True)),
        bonus=known(BonusRule(kind=BonusKind.cumulative_bonus, percent_per_year=50, cap_percent=100, regardless_of_claims=False)),
        sublimits=known([]),
        pre_hospitalisation_days=known(60), post_hospitalisation_days=known(180), consumables_covered=known(True),
        zone_of_city=known({"mumbai": "Zone A"}), **_tier_b(),
    )

def terms_other() -> PolicyTerms:
    return PolicyTerms(
        policy_types=known([PolicyType.individual, PolicyType.floater]),
        room_rent=known(RoomRentRule(proportionate_deduction=False, bands=[
            RoomRentBand(si_min_paise=0, si_max_paise=None, kind=RoomRentKind.no_limit)])),
        copays=known([]),
        deductible_options=known([DeductibleOption(kind=DeductibleKind.none, amounts_paise=[], mandatory=False)]),
        initial_waiting_days=known(30), ped_waiting_months=known(36), specific_waiting_months=known(24),
        restoration=known(RestorationRule(available=True, times=1, percent_of_base_si=100,
                                          trigger=RestorationTrigger.partial_or_full_exhaustion, same_illness_allowed=False)),
        bonus=known(BonusRule(kind=BonusKind.multiplier, percent_per_year=50, cap_percent=100, regardless_of_claims=True)),
        sublimits=known([]),
        pre_hospitalisation_days=known(60), post_hospitalisation_days=known(180), consumables_covered=known(True),
        zone_of_city=known({"mumbai": "Tier 2"}), **_tier_b(),
    )

_PRODUCTS = {
    "legacy": ("test-legacy", "test-legacy", "test-insurer-1", "Test Insurer One Ltd", "Test Legacy Floater", "TSTHLIP00001V012526", terms_legacy),
    "flagship": ("test-flagship", "test-flagship", "test-insurer-1", "Test Insurer One Ltd", "Test Flagship", "TSTHLIP00002V012526", terms_flagship),
    "other": ("test-other", "test-other", "test-insurer-2", "Other Test Insurer Ltd", "Other Test Health", "OTHHLIP00003V012526", terms_other),
}

def product(kind: Literal["legacy", "flagship", "other"] = "legacy") -> ProductVersion:
    pid, fam, iid, iname, pname, uin, terms = _PRODUCTS[kind]
    return ProductVersion(
        product_id=pid, product_family_id=fam, insurer_id=iid, insurer_name=iname, product_name=pname, uin=uin,
        version_label="V01", effective_from="2025-04-01", status=ProductStatus.on_offer,
        documents=[CorpusDocument(doc_id=f"{pid}:cis", kind=DocumentKind.cis, url=f"https://example.invalid/{pid}/cis.pdf",
                                  path=f"fixtures/corpus_min/{pid}-cis.pdf", sha256="0" * 64, pages=12, fetched_at=TS, uin_in_pdf=uin)],
        terms=terms(), tier_a_verified=True, verified_by="fixture", verified_at=TS,
    )

def quote(kind: Literal["legacy", "flagship", "other"] = "flagship", si_lakh: float = 10, premium_rupees: int = 52_000) -> QuoteSnapshot:
    p = product(kind)
    return QuoteSnapshot(
        quote_id=f"q_{p.product_id}_{int(si_lakh)}L", product_id=p.product_id, uin=p.uin, persona_id="persona_a",
        policy_type=PolicyType.floater,
        members=[QuoteMember(member_token="MEMBER_01", relationship="father", age=63),
                 QuoteMember(member_token="MEMBER_02", relationship="mother", age=61),
                 QuoteMember(member_token="MEMBER_03", relationship="daughter", age=28)],
        city="mumbai", zone="Zone A", sum_insured_paise=lakh(si_lakh), premium_paise=premium_rupees * 100, gst_included=True,
        captured_at=TS, source_url="https://example.invalid/quote", screenshot_path="fixtures/corpus_min/quote.png", captured_by="fixture",
    )

def network_hospital() -> NetworkHospital:
    return NetworkHospital(insurer_id="test-insurer-1", hospital_name="Kokilaben Dhirubhai Ambani Hospital", pincode="400053",
                           cashless=True, source_url="https://example.invalid/network", captured_at=TS)

def masked_document_a() -> MaskedDocument:
    return MaskedDocument(
        document_id="doc_FIXTURE_A", household_id="hh_FIXTURE_A", doc_type="policy_schedule",
        pages=[PageText(page=1, ocr=False, text="Policy Schedule\nProposer: MEMBER_01\nPolicy No: POLICY_01\nMobile: PHONE_01\n"
                        "Address: Mumbai\nUIN: SHAHLIP26046V092526\nSum Insured: Rs. 5,00,000\n")],
        tokens=["MEMBER_01", "MEMBER_02", "MEMBER_03", "POLICY_01", "PHONE_01", "EMAIL_01", "ADDRESS_01"],
        report=RedactionReport(
            document_id="doc_FIXTURE_A",
            detected=[RedactionItem(category=PiiCategory.person_name, count=6, action="tokenised"),
                      RedactionItem(category=PiiCategory.phone, count=1, action="tokenised"),
                      RedactionItem(category=PiiCategory.email, count=1, action="tokenised"),
                      RedactionItem(category=PiiCategory.policy_number, count=2, action="tokenised"),
                      RedactionItem(category=PiiCategory.address, count=1, action="generalised"),
                      RedactionItem(category=PiiCategory.pan, count=1, action="redacted"),
                      RedactionItem(category=PiiCategory.aadhaar, count=1, action="redacted"),
                      RedactionItem(category=PiiCategory.dob, count=3, action="generalised")],
            retained=[RetainedCategory.age, RetainedCategory.relationship, RetainedCategory.city, RetainedCategory.sum_insured,
                      RetainedCategory.premium, RetainedCategory.policy_dates, RetainedCategory.declared_condition_category],
            residual_scan_passed=True, low_confidence_spans=0),
    )

_MEMBERS_A = [  # token, relationship to manager (daughter), schedule relationship, age, entry_age, policyholder, manager, declared
    ("MEMBER_01", Relationship.father, Relationship.self_, 63, 57, True, False, []),
    ("MEMBER_02", Relationship.mother, Relationship.spouse, 61, 55, False, False, ["hypertension"]),
    ("MEMBER_03", Relationship.self_, Relationship.daughter, 28, 22, False, True, []),
]

def household_a() -> Household:
    return Household(
        household_id="hh_FIXTURE_A", city="mumbai", persona_id="persona_a",
        # household ages are current at DEMO_TODAY (2026-09-25); schedule ages are at period start (2025-11-01)
        members=[HouseholdMember(member_token=t, relationship_to_manager=rm, age=age + 1, is_policyholder=ph, is_manager=mg, is_insured=True)
                 for t, rm, _rs, age, _ea, ph, mg, _d in _MEMBERS_A],
        constraints=[
            HardConstraint(id="c_min_si", kind=HardConstraintKind.min_sum_insured, params={"amount_paise": lakh(10)}),
            HardConstraint(id="c_no_room_cap", kind=HardConstraintKind.no_room_rent_cap, params={}),
            HardConstraint(id="c_hospital", kind=HardConstraintKind.preferred_hospital_cashless,
                           params={"hospital_name": "Kokilaben Dhirubhai Ambani Hospital", "pincode": "400053"}),
        ],
        preferences=Preferences(),
    )

def schedule_a() -> PolicySchedule:
    ev = "ev_FIXTURE_A_SCHED"
    k = lambda v: Fact(value=v, status=FactStatus.known, evidence_ids=[ev], verified_by_human=False)
    return PolicySchedule(
        document_id="doc_FIXTURE_A", policy_token="POLICY_01",
        insurer_name=k("Star Health and Allied Insurance Company Limited"), product_name=k("Family Health Optima Insurance Plan"),
        uin=k("SHAHLIP26046V092526"), policy_type=k(PolicyType.floater),
        sum_insured_paise=k(lakh(5)), cumulative_bonus_paise=k(lakh(3)), premium_paise=k(3_650_000), premium_gst_included=k(True),
        period_start=k("2025-11-01"), period_end=k("2026-10-31"), first_enrolled=k("2019-11-01"),
        city=k("mumbai"), zone=k("Zone B"),
        members=[ScheduleMember(member_token=t, relationship=k(rs), age=k(age), entry_age=k(ea), member_since=k("2019-11-01"),
                                declared_conditions=k(d))
                 for t, _rm, rs, age, ea, _ph, _mg, d in _MEMBERS_A],
        opted_covers=k([]), deductible_paise=k(0), voluntary_copay_percent=k(0.0),
    )

def ledger(member_token: str, since: str = "2019-11-01", si_lakh: float = 5, declared: tuple[str, ...] = ()) -> MemberContinuityLedger:
    return MemberContinuityLedger(
        member_token=member_token, continuous_since=since,
        tranches=[SiTranche(amount_paise=lakh(si_lakh), since=since, source=MoveType.fresh)],
        spells=[InsurerSpell(insurer_name="Test Insurer One Ltd", product_uin="TSTHLIP00001V012526", start=since, end=None, move_type=MoveType.fresh)],
        declared_conditions=list(declared),
    )

def policy_record_a(product_id: str = "test-legacy", continuous_since: str = "2019-11-01") -> PolicyRecord:
    return PolicyRecord(
        policy_id="pol_FIXTURE_A", household_id="hh_FIXTURE_A", version=1, product_id=product_id, match_status=MatchStatus.exact,
        schedule=schedule_a(), resolved_terms=terms_legacy(),
        ledgers=[ledger("MEMBER_01", continuous_since), ledger("MEMBER_02", continuous_since, declared=("hypertension",)),
                 ledger("MEMBER_03", continuous_since)],
        renewal_date="2026-11-01", status="active",
    )

def household_b() -> Household:
    return Household(
        household_id="hh_FIXTURE_B", city="mumbai", persona_id="persona_b",
        members=[HouseholdMember(member_token="MEMBER_01", relationship_to_manager=Relationship.self_, age=45, is_policyholder=True, is_manager=True, is_insured=True),
                 HouseholdMember(member_token="MEMBER_02", relationship_to_manager=Relationship.spouse, age=42, is_policyholder=False, is_manager=False, is_insured=True)],
        constraints=[], preferences=Preferences(),
    )

def schedule_b() -> PolicySchedule:
    ev = "ev_FIXTURE_B_NOTICE"
    k = lambda v: Fact(value=v, status=FactStatus.known, evidence_ids=[ev])
    return PolicySchedule(
        document_id="doc_FIXTURE_B", policy_token="POLICY_01",
        insurer_name=k("Care Health Insurance Limited"), product_name=k("Care"), uin=k("CHIHLIP26055V092526"),
        policy_type=k(PolicyType.floater), sum_insured_paise=k(lakh(5)), cumulative_bonus_paise=k(lakh(1)),
        premium_paise=k(2_890_000), premium_gst_included=k(True), period_start=k("2025-10-01"), period_end=k("2026-09-30"),
        first_enrolled=k("2022-10-01"), city=k("mumbai"), zone=k("Zone 2"),
        members=[ScheduleMember(member_token="MEMBER_01", relationship=k(Relationship.self_), age=k(44), entry_age=k(41),
                                member_since=k("2022-10-01"), declared_conditions=k([])),
                 ScheduleMember(member_token="MEMBER_02", relationship=k(Relationship.spouse), age=k(41), entry_age=k(38),
                                member_since=k("2022-10-01"), declared_conditions=k([]))],
        opted_covers=k([]), deductible_paise=k(0), voluntary_copay_percent=k(0.0),
        claims=[ClaimRecord(member_token="MEMBER_02", date="2026-09-10", amount_paise=8_500_000, status="settled", evidence_ids=["ev_FIXTURE_B_USER"])],
    )

def policy_record_b(product_id: str = "care-care") -> PolicyRecord:
    return PolicyRecord(
        policy_id="pol_FIXTURE_B", household_id="hh_FIXTURE_B", version=1, product_id=product_id, match_status=MatchStatus.exact,
        schedule=schedule_b(), resolved_terms=terms_legacy(),
        ledgers=[ledger("MEMBER_01", "2022-10-01"), ledger("MEMBER_02", "2022-10-01")],
        renewal_date="2026-10-01", status="active",
    )

def continuity_report_renew_a() -> ContinuityReport:
    def member(token: str, declared: bool) -> MemberContinuity:
        return MemberContinuity(member_token=token, continuous_months=84, tranches=[TrancheState(
            amount_paise=lakh(5), since="2019-11-01", moratorium_months_served=84, moratorium_complete=True,
            ped_wait=WaitState(required_months=36 if declared else 0, served_months=84, remaining_months=0),
            specific_wait=WaitState(required_months=24, served_months=84, remaining_months=0))])
    return ContinuityReport(
        action=Action.renew, target_product_id="test-legacy", target_sum_insured_paise=lakh(5), as_of="2026-09-25",
        renewal_date="2026-11-01", days_to_renewal=37, portability_window=WindowStatus.not_applicable,
        members=[member("MEMBER_01", False), member("MEMBER_02", True), member("MEMBER_03", False)],
        credits_carried=[CreditType.bonus, CreditType.initial_waiting, CreditType.moratorium, CreditType.ped_waiting,
                         CreditType.specific_waiting, CreditType.sum_insured],
        risk_level=RiskLevel.low,
    )

def comparable_terms_flagship_10l() -> ComparableTerms:
    t = terms_flagship()
    return ComparableTerms(
        action=Action.migrate, insurer_id="test-insurer-1", product_id="test-flagship", uin="TSTHLIP00002V012526",
        policy_type=PolicyType.floater, member_tokens=["MEMBER_01", "MEMBER_02", "MEMBER_03"],
        sum_insured_paise=lakh(10), cumulative_bonus_paise=lakh(3), premium_paise=5_200_000, gst_included=True,
        room_rent=t.room_rent.value, copays=[], deductible_paise=0, restoration=t.restoration.value, bonus=t.bonus.value,
        sublimits=[],
        members=[MemberTerms(member_token="MEMBER_01", copay_percent_effective=0, ped_waiting_remaining_months=0, specific_waiting_remaining_months=24),
                 MemberTerms(member_token="MEMBER_02", copay_percent_effective=0, ped_waiting_remaining_months=36, specific_waiting_remaining_months=24),
                 MemberTerms(member_token="MEMBER_03", copay_percent_effective=0, ped_waiting_remaining_months=0, specific_waiting_remaining_months=24)],
        credits_carried=sorted([CreditType.bonus, CreditType.initial_waiting, CreditType.moratorium, CreditType.ped_waiting,
                                CreditType.specific_waiting, CreditType.sum_insured]),
        period_start="2026-11-01",
    )

def continuity_report_migrate_a_10l() -> ContinuityReport:
    base = continuity_report_renew_a()
    return base.model_copy(update=dict(
        action=Action.migrate, target_product_id="test-flagship", target_sum_insured_paise=lakh(10),
        resets=[Reset(credit=CreditType.moratorium, member_token=m, portion_paise=lakh(5), reason="Enhanced sum insured starts fresh", rule_id="R-SI-ENH")
                for m in ("MEMBER_01", "MEMBER_02", "MEMBER_03")],
        unknowns=[Unknown(code="BONUS_TRANSFER_TERMS", description="How accrued bonus transfers on migration", rule_id="R-MIG-CARRY", resolvable_by="insurer_call"),
                  Unknown(code="ENHANCEMENT_UNDERWRITING", description="Insurer may underwrite the enhanced portion", rule_id="R-SI-ENH-UW", resolvable_by="none")],
        risk_level=RiskLevel.medium,
    ))

def candidate_migrate_a() -> Candidate:
    return Candidate(
        candidate_id="cand_FIXTURE_MIG", action=Action.migrate, product_id="test-flagship", sum_insured_paise=lakh(10),
        quote_id="q_test-flagship_10L", premium_paise=5_200_000, eligible=True,
        constraints=[ConstraintEval(constraint_id="c_min_si", result=ConstraintResult.pass_, detail="₹10,00,000 ≥ ₹10,00,000"),
                     ConstraintEval(constraint_id="c_no_room_cap", result=ConstraintResult.pass_, detail="Any room")],
        diffs=[DimensionDiff(dimension=Dimension.room_rent, result=Comparison.better, material=False,
                             current_display="Up to ₹5,000/day", candidate_display="Any room", evidence_ids=["ev_TEST_0001"])],
        continuity=continuity_report_migrate_a_10l(),
        fixes_material_issues=["MI-HARD-FAIL:c_min_si", "MI-ROOM-CAP"], introduces_material_issues=[], qualifies=True,
        verdict_reasons=[ReasonItem(code="FIXES_ROOM_CAP", text="Any room instead of up to ₹5,000/day", evidence_ids=["ev_TEST_0001"])],
    )

def recommendation_a() -> Recommendation:
    cand = candidate_migrate_a()
    return Recommendation(
        recommendation_id="rec_FIXTURE_A", policy_id="pol_FIXTURE_A", household_id="hh_FIXTURE_A", action=Action.migrate,
        chosen_candidate_id=cand.candidate_id,
        current_issues=[ReasonItem(code="MI-ROOM-CAP", text="Room rent capped at ₹5,000/day", evidence_ids=["ev_TEST_0001"])],
        reasons=[ReasonItem(code="FIXES_ROOM_CAP", text="Any room eligibility", evidence_ids=["ev_TEST_0001"]),
                 ReasonItem(code="KEEPS_MORATORIUM", text="84 months served; moratorium complete", evidence_ids=[])],
        counter_risks=[ReasonItem(code="RESETS_ON_ENHANCED_PORTION", text="Fresh waiting periods on the additional ₹5,00,000")],
        unknowns=cand.continuity.unknowns, confidence=Confidence.medium, candidates=[cand],
        explanation=None, explanation_source="template", created_at=TS, inputs_hash="sha256:" + "0" * 64,
    )

def approval_a() -> ApprovalSnapshot:
    terms = comparable_terms_flagship_10l()
    return ApprovalSnapshot(
        approval_id="apr_FIXTURE_A", recommendation_id="rec_FIXTURE_A", candidate_id="cand_FIXTURE_MIG", household_id="hh_FIXTURE_A",
        terms=terms, terms_hash="sha256:" + "1" * 64, acknowledged_unknowns=["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"],
        max_payable_paise=terms.premium_paise, approved_by_member_token="MEMBER_03", approved_at=TS, expires_at="2026-09-20T10:00:00.000000Z",
        policyholder_confirmation_evidence_id="ev_VOICE_1",
    )

def final_terms_match_a() -> FinalTerms:
    return FinalTerms(quote_ref="qr_FIXTURE_A", terms=comparable_terms_flagship_10l(), terms_hash="sha256:" + "1" * 64,
                      pay_url="http://localhost:8200/v1/quotes/qr_FIXTURE_A/pay", fetched_at=TS)

def term_diff_room_rent() -> TermDiff:
    return TermDiff(matched=False, changes=[
        TermChange(path="room_rent", approved="any_room", final="single_private_ac", severity=Severity.material, direction=Direction.worse,
                   message="Room eligibility changed: Any room → Single private A/C room"),
        TermChange(path="premium_paise", approved=5_200_000, final=4_940_000, severity=Severity.informational, direction=Direction.better,
                   message="Premium: ₹52,000 → ₹49,400 (₹2,600 lower)"),
    ])

def receipt_mock() -> Receipt:
    return Receipt(payment_id="pay_FIXTURE_A", pine_order_id=None, amount_paise=5_200_000, status="succeeded",
                   p3p_receipt="mock-receipt", mode="mock", created_at=TS)

def gate_record_paused_a() -> GateRecord:
    return GateRecord(approval=approval_a(), state=GateState.paused_terms_changed, consent_id="consent_FIXTURE", mandate_id="mandate_FIXTURE",
                      last_final_terms=final_terms_match_a(), last_diff=term_diff_room_rent(),
                      history=[{"from": "ready", "to": "rechecking", "at": TS, "reason": "execute"},
                               {"from": "rechecking", "to": "paused_terms_changed", "at": TS, "reason": "material change"}])

def audit_event() -> AuditEvent:
    return AuditEvent(seq=1, audit_id="aud_FIXTURE_1", household_id="hh_FIXTURE_A", at=TS, actor=Actor.system, type="privacy.masked",
                      summary="PII masked: 6 names, 1 phone, 1 email", data={"counts": {"person_name": 6}},
                      prev_hash="sha256:0", hash="sha256:" + "2" * 64)

def job() -> Job:
    return Job(job_id="job_FIXTURE_1", kind="upload", status=JobStatus.succeeded, result_ref="pol_FIXTURE_A")

def verification_task() -> VerificationTask:
    return VerificationTask(verification_id="ver_FIXTURE_1", household_id="hh_FIXTURE_A", purpose="household_confirmation",
                            callee_member_token="MEMBER_01", recommendation_id="rec_FIXTURE_A", candidate_id="cand_FIXTURE_MIG",
                            language="hi-IN", channel="fake",
                            script="Namaste. Aapki beti ne Super Star policy chuni hai, das lakh ka cover. Kya aap is badlaav ke liye haan kehte hain?",
                            status="completed", outcome="confirmed", confidence=0.9, evidence_id="ev_VOICE_1",
                            transcript_ref="data/voice/ver_FIXTURE_1.json", simulated_counterparty=True)

EXAMPLES: dict[str, Callable[[], BaseModel]] = {
    "Evidence": evidence,
    "PolicyTerms": terms_legacy,
    "ProductVersion": product,
    "QuoteSnapshot": quote,
    "NetworkHospital": network_hospital,
}

EXAMPLES.update({
    "MaskedDocument": masked_document_a,
    "RedactionReport": lambda: masked_document_a().report,
    "PolicySchedule": schedule_a,
    "Household": household_a,
    "PolicyRecord": policy_record_a,
    "ContinuityReport": continuity_report_renew_a,
})

EXAMPLES.update({
    "Candidate": candidate_migrate_a, "Recommendation": recommendation_a, "ComparableTerms": comparable_terms_flagship_10l,
    "ApprovalSnapshot": approval_a, "FinalTerms": final_terms_match_a, "TermDiff": term_diff_room_rent, "GateRecord": gate_record_paused_a,
    "Receipt": receipt_mock, "AuditEvent": audit_event, "Job": job, "VerificationTask": verification_task,
})
