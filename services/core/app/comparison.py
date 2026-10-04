"""Transient comparison of reviewed facts. No insurer retrieval, advice or payment grant."""
from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.rail_demo import operator

Amount = Annotated[int, Field(strict=True, ge=0, le=10**13)]
Fingerprint = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Basis(Model):
    variant: Fingerprint | None = None
    exclusions: Fingerprint | None = None
    riders: Fingerprint | None = None
    room: Fingerprint | None = None
    copay: Fingerprint | None = None
    waiting: Fingerprint | None = None
    network: Fingerprint | None = None


class ReviewedDocument(Model):
    id: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
    reviewed: Literal[True]
    sample: bool
    document_type: Literal["quote", "benefit_illustration", "existing_policy", "renewal_offer", "synthetic_example", "unclassified"]
    uin: Annotated[str, Field(pattern=r"^(?:\d{3}[NBL]\d{3}V\d{2}|[A-Z]{3}HLIP\d{5}V\d{6})$")] | None = None
    cover_paise: Amount | None = None
    premium_first_paise: Amount | None = None
    premium_later_paise: Amount | None = None
    frequency: Literal["annual", "half_yearly", "quarterly", "monthly", "single"] | None = None
    term_years: Annotated[int, Field(strict=True, ge=1, le=120)] | None = None
    pay_years: Annotated[int, Field(strict=True, ge=1, le=120)] | None = None
    illustrated_on: date | None = None
    quote_valid_until: date | None = None
    basis: Basis


class Preferences(Model):
    min_cover_paise: Amount | None = None
    max_premium_paise: Amount | None = None


class ComparisonRequest(Model):
    kind: Literal["life", "health"]
    baseline_id: str
    documents: Annotated[list[ReviewedDocument], Field(min_length=1, max_length=5)]
    preferences: Preferences

    @model_validator(mode="after")
    def unique_documents(self):
        ids = [doc.id for doc in self.documents]
        if len(set(ids)) != len(ids) or self.baseline_id not in ids:
            raise ValueError("Document IDs must be unique and include the baseline")
        for doc in self.documents:
            if doc.uin and ((self.kind == "life") != doc.uin[0].isdigit()):
                raise ValueError("UIN belongs to a different comparison category")
        return self


def analyse(body: ComparisonRequest, *, as_of: date | None = None) -> dict:
    today = as_of or datetime.now(ZoneInfo("Asia/Kolkata")).date()
    baseline = next(doc for doc in body.documents if doc.id == body.baseline_id)
    dimensions = ["cover_paise", "frequency", "variant", "exclusions"] + (
        ["term_years", "pay_years", "riders"] if body.kind == "life"
        else ["room", "copay", "waiting", "network"]
    )
    rows = []
    trace = []
    for doc in body.documents:
        checks = []
        def check(code, status, text):
            checks.append({"code": code, "status": status, "text": text})
        minimum = body.preferences.min_cover_paise
        cap = body.preferences.max_premium_paise
        check("minimum_cover", "unknown" if not minimum or not doc.cover_paise else "pass" if doc.cover_paise >= minimum else "fail",
              "Compare base cover against your entered minimum; bonus is excluded.")
        for key in ["premium_first_paise", "premium_later_paise"]:
            value = getattr(doc, key)
            check(key, "unknown" if not cap or not value else "pass" if value <= cap else "fail",
                  "Check this year's stated total against your budget at the stated payment frequency.")
        check("quote_date", "unknown" if doc.illustrated_on is None else "fail" if doc.illustrated_on > today else "pass",
              "The document date must be provided and cannot be in the future.")
        check("quote_expiry", "unknown" if doc.quote_valid_until is None else "fail" if doc.quote_valid_until < today or (doc.illustrated_on and doc.quote_valid_until < doc.illustrated_on) else "pass",
              "Expiry is checked against today's date and document date; insurer validity is not independently verified.")
        check("product_version", "unknown" if doc.uin is None else "fail" if doc.uin == "104N127V05" else "pass",
              "Axis 104N127V05 is withdrawn for new purchase; other UINs are recorded, not proof of current availability.")
        check("offer_type", "pass" if doc.document_type in ("quote", "benefit_illustration", "renewal_offer") else "unknown",
              "An existing policy or unclassified document is not a new offer. Document classification is your reviewed entry.")
        if body.kind == "life":
            check("term_consistency", "unknown" if not doc.term_years or not doc.pay_years else "fail" if doc.pay_years > doc.term_years else "pass",
                  "Premium-paying term cannot exceed policy term.")
        check("payment_frequency", "unknown" if not doc.frequency else "fail" if doc.frequency == "single" else "pass",
              "Budget is per stated payment frequency. Single-premium comparison is not supported by the two-year check.")
        basis_checks = []
        for dimension in dimensions:
            own = getattr(doc.basis, dimension) if dimension in Basis.model_fields else getattr(doc, dimension)
            reference = getattr(baseline.basis, dimension) if dimension in Basis.model_fields else getattr(baseline, dimension)
            status = "unknown" if own in (None, 0) or reference in (None, 0) else "same" if own == reference else "different"
            basis_checks.append({"dimension": dimension, "status": status})
        comparable = all(item["status"] == "same" for item in basis_checks)
        acceptable = all(item["status"] == "pass" for item in checks)
        row = {"id": doc.id, "baseline": doc.id == baseline.id, "source": "synthetic_example" if doc.sample else "user_reviewed_document",
               "checks": checks, "basis": basis_checks, "price_comparable": comparable,
               "ready_for_followup": acceptable and comparable,
               "status": "ready_for_followup" if acceptable and comparable else "needs_evidence" if any(item["status"] == "unknown" for item in checks + basis_checks) else "review_differences"}
        rows.append(row)
        trace.append({"rule": "REVIEWED_FACTS_AND_MATCHING_BASIS", "document_id": doc.id,
                      "checks": {c["code"]: c["status"] for c in checks}, "price_comparable": comparable})
    ready = [doc for doc in body.documents if next(row for row in rows if row["id"] == doc.id)["ready_for_followup"]]
    # Prefer only an offer that is no dearer in BOTH years than every other
    # comparable offer; conflicting teaser/later prices and ties remain unranked.
    preferred = None
    if len(ready) >= 2:
        winners = [doc for doc in ready if all(
            doc.premium_first_paise <= other.premium_first_paise and
            doc.premium_later_paise <= other.premium_later_paise
            for other in ready
        )]
        if len(winners) == 1:
            preferred = winners[0].id
    trace.append({"rule": "NO_TEASER_PRICE_RANKING", "comparable_ready_count": len(ready), "preferred_followup_document": preferred})
    return {
        "kind": body.kind, "as_of": today.isoformat(), "baseline_id": baseline.id,
        "rows": rows, "preferred_followup_document": preferred,
        "outcome": "followup_priority" if preferred else "multiple_options" if len(ready) >= 2 else "needs_evidence",
        "explanation": "This offer has the lowest submitted first- and later-year premiums among matching reviewed offers within your entered constraints. Follow up with the insurer; no purchase recommendation or underwriting approval is established." if preferred else "There is no uniquely cheaper matching offer with sufficient reviewed evidence. Resolve unknowns and differences before choosing on price.",
        "payment_authorized": False, "final_offer_verified": False,
        "underwriting_verified": False, "continuity_computed": False,
        "inputs_retained": False, "trace": trace,
        "limitations": ["Health text fingerprints establish exact text equality only; they do not establish legal equivalence or calculate continuity credits.",
                        "Source fields and dates are user-reviewed entries, not live insurer verification.",
                        "This service has no insurer, voice, consent or payment access."],
    }


router = APIRouter(prefix="/demo/comparison", dependencies=[Depends(operator)])


@router.post('/reviewed-facts')
async def compare(request: Request):
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > 64 * 1024:
            raise HTTPException(413, 'Comparison input exceeds 64 KB')
        chunks.append(chunk)
    try:
        body = ComparisonRequest.model_validate_json(b''.join(chunks))
    except (ValidationError, ValueError):
        # Do not echo invalid field contents, personal notes or schema errors.
        raise HTTPException(422, 'Use one to five reviewed documents and valid comparison fields') from None
    return analyse(body)
