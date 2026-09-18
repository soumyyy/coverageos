"""Deterministic example instances for tests and fixtures. No randomness, no real people."""
from typing import Callable, Literal
from pydantic import BaseModel
from app.contracts.common import Evidence, ExtractionMethod, Fact, FactStatus, SourceType, lakh
from app.contracts.terms import (
    BonusKind, BonusRule, CopayRule, CopayTrigger, DeductibleKind, DeductibleOption, PolicyTerms, PolicyType,
    RestorationRule, RestorationTrigger, RoomRentBand, RoomRentKind, RoomRentRule, Sublimit, SublimitCategory,
)
from app.contracts.corpus import CorpusDocument, DocumentKind, NetworkHospital, ProductStatus, ProductVersion, QuoteMember, QuoteSnapshot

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

EXAMPLES: dict[str, Callable[[], BaseModel]] = {
    "Evidence": evidence,
    "PolicyTerms": terms_legacy,
    "ProductVersion": product,
    "QuoteSnapshot": quote,
    "NetworkHospital": network_hospital,
}
