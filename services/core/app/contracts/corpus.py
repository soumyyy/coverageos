from enum import StrEnum
from typing import Literal
from app.contracts.common import ISODate, Model, Paise
from app.contracts.terms import PolicyTerms, PolicyType

class DocumentKind(StrEnum):
    wording = "wording"
    cis = "cis"
    prospectus = "prospectus"
    brochure = "brochure"

class ProductStatus(StrEnum):
    on_offer = "on_offer"
    withdrawn = "withdrawn"
    unknown = "unknown"

class CorpusDocument(Model):
    doc_id: str
    kind: DocumentKind
    url: str
    path: str
    sha256: str
    pages: int
    fetched_at: str
    uin_in_pdf: str | None = None

class ProductVersion(Model):
    product_id: str
    product_family_id: str
    insurer_id: str
    insurer_name: str
    product_name: str
    uin: str
    version_label: str | None = None
    effective_from: ISODate | None = None
    status: ProductStatus
    documents: list[CorpusDocument]
    terms: PolicyTerms
    tier_a_verified: bool
    verified_by: str | None = None
    verified_at: str | None = None

class QuoteMember(Model):
    member_token: str
    relationship: str
    age: int

class QuoteSnapshot(Model):
    quote_id: str
    product_id: str
    uin: str
    persona_id: str
    policy_type: PolicyType
    members: list[QuoteMember]
    city: str
    zone: str | None = None
    sum_insured_paise: Paise
    deductible_paise: Paise | None = None
    opted_covers: list[str] = []
    premium_paise: Paise
    gst_included: bool
    captured_at: str
    source: Literal["official_insurer_quote"] = "official_insurer_quote"
    source_url: str
    screenshot_path: str
    valid_until: ISODate | None = None
    captured_by: str

class NetworkHospital(Model):
    insurer_id: str
    hospital_name: str
    pincode: str
    cashless: bool
    source_url: str
    captured_at: str
