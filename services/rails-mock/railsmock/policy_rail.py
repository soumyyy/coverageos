"""Capability 3 (new): an insurance policy and quote rail, the "fourth rail" from our Round 2 answer, with
Bima Sugam as the partner. Three calls: fetch the policy in force with continuity computed, get binding quotes,
and turn an approved quote into a payment order on Pine and, once paid, into exactly one policy."""
import copy
import re
from datetime import date, timedelta

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from railsmock import demo_data, pine, scenarios
from railsmock.config import Settings
from railsmock.hashing import terms_hash
from railsmock.store import Store

NS_POLICY_ORDER, NS_ISSUED = "policy_order", "policy_issued"
LOADING_PERCENT = 18


class OrderRequest(BaseModel):
    approval_id: str = Field(description="Coverage's id for the household's approval of this quote")
    approved_terms_hash: str = Field(description="terms_hash of the quote the household approved")


class IssueRequest(BaseModel):
    payment_ref: str = Field(description="The Pine order_id that was paid")


def error(status: int, code: str, message: str, **extra) -> JSONResponse:
    return JSONResponse({"code": code, "message": message, **extra}, status_code=status)


def differences(quoted: dict, final: dict) -> list[dict]:
    out = []
    for field in sorted(set(quoted) | set(final)):
        a, b = quoted.get(field), final.get(field)
        if a != b:
            item = {"field": field, "quoted": a, "final": b}
            if field.endswith("_paise"):
                item["quoted_display"] = demo_data.rupees(a) if isinstance(a, int) else None
                item["final_display"] = demo_data.rupees(b) if isinstance(b, int) else None
            out.append(item)
    return out


def apply_scenario(name: str, quote: dict) -> tuple[dict, str | None, str]:
    """Returns (final_terms, underwriting_note, applied_scenario)."""
    terms = copy.deepcopy(quote["terms"])
    action = quote["action"]
    if name == "room_rent_cap_added":
        if terms["room_rent"] == "capped":
            return terms, None, "ok"
        terms.update(room_rent="capped", room_rent_limit_paise_per_day=500000, proportionate_deduction=True)
        return terms, None, name
    if name == "underwriting_loading" and action in ("port", "migrate"):
        terms["premium_paise"] = (terms["premium_paise"] * (100 + LOADING_PERCENT) + 50) // 100
        return terms, (f"Accepted with {LOADING_PERCENT}% loading for MEMBER_01 (declared hypertension). "
                       "Illustrative loading."), name
    if name == "version_revised":
        m = re.match(r"^(.+V)(\d{2})(\d{4})$", terms["uin"])
        if m and int(m[2]) < 99:
            terms["uin"] = f"{m[1]}{int(m[2]) + 1:02d}{m[3]}"
            return terms, None, name
    return terms, None, "ok"


def build(settings: Settings, store: Store) -> FastAPI:
    app = FastAPI(
        root_path_in_servers=False,
        servers=[{"url": f"{settings.public_base_url}/bima-sugam"}],
        title="Bima Sugam policy and quote rail (mock, new capability)",
        version="1.0",
        description="Capability 3 for the Coverage agent. Partner: Bima Sugam (insurers' own platform). "
                    "Authenticate with the x-api-key header.",
    )

    def auth(x_api_key: str = Header(default="")) -> None:
        if x_api_key != settings.api_key:
            raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Missing or invalid x-api-key"})

    async def gate(target: str, request: Request):
        name = scenarios.take(store, target, request)
        return name, await scenarios.infra_failure(name, settings)

    @app.get("/v1/policies/{policy_ref}", dependencies=[Depends(auth)])
    async def get_policy(policy_ref: str, request: Request):
        """The policy in force: members, sum insured, bonus, claims, and each member's continuity (waiting
        periods served, moratorium) computed by the rail."""
        _, failure = await gate("policy.policy", request)
        if failure is not None:
            return failure
        if policy_ref != demo_data.POLICY_REF:
            return error(404, "POLICY_NOT_FOUND", f"No policy {policy_ref}")
        return demo_data.policy_in_force(settings)

    @app.get("/v1/policies/{policy_ref}/quotes", dependencies=[Depends(auth)])
    async def get_quotes(policy_ref: str, request: Request):
        """Binding quotes for this renewal: renew as is, migrate within the insurer, and ports. Each quote has
        structured terms, a terms_hash, a validity date and its effect on continuity."""
        _, failure = await gate("policy.quotes", request)
        if failure is not None:
            return failure
        if policy_ref != demo_data.POLICY_REF:
            return error(404, "POLICY_NOT_FOUND", f"No policy {policy_ref}")
        today = settings.today()
        policy = demo_data.policy_in_force(settings)
        window = policy["porting_window"]
        port_open = date.fromisoformat(window["opens"]) <= today <= date.fromisoformat(window["closes"])
        return {"policy_ref": policy_ref, "as_of": today.isoformat(), "porting_window": {**window, "open_today": port_open},
                "quotes": demo_data.quotes(settings)}

    @app.post("/v1/quotes/{quote_ref}/orders", dependencies=[Depends(auth)])
    async def create_payment_order(quote_ref: str, body: OrderRequest, request: Request):
        """The insurer rechecks the quote and creates its payment order on Pine. The order's merchant_metadata
        carries the FINAL terms_hash. If the final terms differ from the quote, the differences are listed."""
        name, failure = await gate("policy.order", request)
        if failure is not None:
            return failure
        quote = demo_data.quote(settings, quote_ref)
        if not quote:
            return error(404, "QUOTE_NOT_FOUND", f"No quote {quote_ref}")
        today = settings.today()
        if quote["action"] == "port":
            window = demo_data.policy_in_force(settings)["porting_window"]
            if not date.fromisoformat(window["opens"]) <= today <= date.fromisoformat(window["closes"]):
                return error(422, "PORT_WINDOW_CLOSED", "Porting is allowed only 60 to 30 days before renewal", porting_window=window)
        if name == "quote_expired" or today > date.fromisoformat(quote["valid_until"]):
            return error(410, "QUOTE_EXPIRED", "This quote is no longer valid; fetch fresh quotes", valid_until=quote["valid_until"])
        if quote["action"] == "port":
            if name == "port_declined":
                return error(422, "PORT_DECLINED", "The new insurer declined the port after underwriting "
                             "(declared hypertension for MEMBER_01). Renew the current policy instead.")

        reference = f"{quote_ref}-{body.approval_id}"[:50]
        existing_id = store.get(pine.NS_REF, reference)
        if existing_id:
            record = store.get(NS_POLICY_ORDER, existing_id)
        else:
            final_terms, underwriting_note, applied = apply_scenario(name, quote)
            final_hash = terms_hash(final_terms)
            order = pine.create_order(store, pine.CreateOrder(
                merchant_order_reference=reference,
                order_amount=pine.Amount(value=final_terms["premium_paise"]),
                purchase_details={"customer": {"customer_id": "hh_sharma"}},
                merchant_metadata={"quote_ref": quote_ref, "quote_version": str(quote["quote_version"]),
                                   "terms_hash": final_hash, "insurer": final_terms["insurer"],
                                   "approval_id": body.approval_id},
            ))
            record = {
                "order_id": order["order_id"], "quote_ref": quote_ref, "action": quote["action"],
                "approval_id": body.approval_id, "final_terms": final_terms, "final_terms_hash": final_hash,
                "quoted_terms_hash": quote["terms_hash"], "differences": differences(quote["terms"], final_terms),
                "underwriting_note": underwriting_note, "scenario_applied": applied,
            }
            store.put(NS_POLICY_ORDER, order["order_id"], record)
        premium = record["final_terms"]["premium_paise"]
        return {
            "order_id": record["order_id"],
            "amount": {"value": premium, "currency": "INR"},
            "amount_display": demo_data.rupees(premium),
            "final_terms": record["final_terms"],
            "final_terms_hash": record["final_terms_hash"],
            "approved_terms_hash": body.approved_terms_hash,
            "terms_match_approval": record["final_terms_hash"] == body.approved_terms_hash,
            "differences_from_quote": record["differences"],
            "underwriting_note": record["underwriting_note"],
            "next_step": "Pay with Pine conditional-pay using the approved terms hash; Pine refuses if they differ.",
        }

    @app.post("/v1/quotes/{quote_ref}/issue", dependencies=[Depends(auth)])
    async def issue(quote_ref: str, body: IssueRequest, request: Request):
        """Issue exactly one policy for a paid Pine order. Repeating the call returns the same policy."""
        name, failure = await gate("policy.issue", request)
        if failure is not None:
            return failure
        issued = store.get(NS_ISSUED, body.payment_ref)
        if issued:
            return {**issued, "idempotent_replay": True}
        record = store.get(NS_POLICY_ORDER, body.payment_ref)
        if not record:
            return error(404, "ORDER_NOT_FOUND", f"No insurer order {body.payment_ref}")
        if record["quote_ref"] != quote_ref:
            return error(409, "QUOTE_MISMATCH", "This payment belongs to a different quote", paid_quote_ref=record["quote_ref"])
        order = store.get(pine.NS_ORDER, body.payment_ref)
        if order["status"] != "PROCESSED":
            return error(409, "PAYMENT_NOT_COMPLETE", f"Pine order is {order['status']}; issue only after it is PROCESSED")
        if name == "issue_pending":
            return JSONResponse({"status": "PENDING", "message": "Issuance queued at the insurer; call again shortly"}, status_code=202)
        terms = record["final_terms"]
        renewal = settings.renewal_date
        policy = {
            "status": "ISSUED",
            "policy_number": f"{terms['insurer'][:3].upper()}-{renewal.year}-{store.next_seq('policy'):06d}",
            "insurer": terms["insurer"], "product": terms["product"], "uin": terms["uin"],
            "period_start": renewal.isoformat(),
            "period_end": (renewal.replace(year=renewal.year + 1) - timedelta(days=1)).isoformat(),
            "sum_insured_display": demo_data.rupees(terms["sum_insured_paise"]),
            "premium_paid_display": demo_data.rupees(terms["premium_paise"]),
            "terms_hash": record["final_terms_hash"],
            "payment_ref": body.payment_ref,
            "continuity": demo_data.quote(settings, quote_ref)["continuity_effect"],
        }
        store.put(NS_ISSUED, body.payment_ref, policy)
        return policy

    return app
