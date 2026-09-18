from enum import StrEnum
from typing import Literal
from app.contracts.common import Model

class PiiCategory(StrEnum):
    person_name = "person_name"
    phone = "phone"
    email = "email"
    policy_number = "policy_number"
    address = "address"
    pan = "pan"
    aadhaar = "aadhaar"
    bank_account = "bank_account"
    ifsc = "ifsc"
    dob = "dob"
    signature = "signature"
    other_identifier = "other_identifier"

class RetainedCategory(StrEnum):
    age = "age"
    relationship = "relationship"
    sex = "sex"
    city = "city"
    sum_insured = "sum_insured"
    premium = "premium"
    policy_dates = "policy_dates"
    declared_condition_category = "declared_condition_category"
    claims_metadata = "claims_metadata"
    tenure = "tenure"

class PageText(Model):
    page: int
    text: str
    ocr: bool

class RedactionItem(Model):
    category: PiiCategory
    count: int
    action: Literal["tokenised", "redacted", "generalised"]

class RedactionReport(Model):
    document_id: str
    detected: list[RedactionItem]
    retained: list[RetainedCategory]
    residual_scan_passed: bool
    low_confidence_spans: int

class MaskedDocument(Model):
    document_id: str
    household_id: str
    doc_type: Literal["policy_schedule", "renewal_notice", "policy_document", "unknown"]
    pages: list[PageText]
    tokens: list[str]
    report: RedactionReport
