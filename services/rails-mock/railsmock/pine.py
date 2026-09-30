"""Pine Labs mock. Endpoint paths and field names follow Pine's Online Payments docs (Orders API); the one addition
is capability 1, POST /api/pay/v1/orders/{order_id}/conditional-pay, which Pine does not offer today."""
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from railsmock import scenarios
from railsmock.config import Settings
from railsmock.store import Store

MERCHANT_ID = "111077"
NS_ORDER, NS_REF, NS_TOKEN = "pine_order", "pine_ref", "pine_token"
METADATA_MAX_PAIRS, METADATA_MAX_CHARS = 10, 256


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class Amount(BaseModel):
    value: int = Field(ge=100, description="Amount in paise")
    currency: str = "INR"


class TokenRequest(BaseModel):
    client_id: str
    client_secret: str
    grant_type: str = "client_credentials"


class CreateOrder(BaseModel):
    merchant_order_reference: str = Field(max_length=50)
    order_amount: Amount
    pre_auth: bool = False
    allowed_payment_methods: list[str] = ["UPI", "CARD"]
    integration_mode: str = "REDIRECT"
    callback_url: str | None = None
    purchase_details: dict | None = None
    merchant_metadata: dict[str, str] | None = None


class ConditionalPay(BaseModel):
    approval_id: str = Field(description="The household's approval this payment carries out")
    approved_terms_hash: str = Field(description="sha256 fingerprint of the terms the household approved")
    approved_amount: Amount = Field(description="The most the household approved paying")
    payment_method: str = "UPI"


def pine_error(status: int, code: str, message: str, **extra) -> JSONResponse:
    return JSONResponse({"code": code, "message": message, **extra}, status_code=status)


def create_order(store: Store, body: CreateOrder) -> dict:
    """Create (or return the existing) order for a merchant_order_reference. Shared with the policy-rail mock,
    which plays the insurer creating its payment order on Pine."""
    existing = store.get(NS_REF, body.merchant_order_reference)
    if existing:
        return store.get(NS_ORDER, existing)
    meta = body.merchant_metadata or {}
    if len(meta) > METADATA_MAX_PAIRS or any(len(k) > METADATA_MAX_CHARS or len(v) > METADATA_MAX_CHARS for k, v in meta.items()):
        raise HTTPException(400, {"code": "INVALID_REQUEST", "message": "merchant_metadata allows at most 10 pairs of 256 characters"})
    seq = store.next_seq("pine_order")
    order_id = f"v1-{datetime.now(timezone.utc):%y%m%d%H%M%S}-aa-{seq:06d}"
    now = _now()
    order = {
        "order_id": order_id,
        "merchant_order_reference": body.merchant_order_reference,
        "type": "CHARGE",
        "status": "CREATED",
        "merchant_id": MERCHANT_ID,
        "order_amount": body.order_amount.model_dump(),
        "pre_auth": body.pre_auth,
        "allowed_payment_methods": body.allowed_payment_methods,
        "integration_mode": body.integration_mode,
        "callback_url": body.callback_url,
        "purchase_details": body.purchase_details or {},
        "merchant_metadata": meta,
        "payments": [],
        "created_at": now,
        "updated_at": now,
    }
    store.put(NS_ORDER, order_id, order)
    store.put(NS_REF, body.merchant_order_reference, order_id)
    return order


def build(settings: Settings, store: Store) -> FastAPI:
    app = FastAPI(
        root_path_in_servers=False,
        servers=[{"url": f"{settings.public_base_url}/pine"}],
        title="Pine Labs (mock) + conditional payment capability",
        version="1.0",
        description="Mock of Pine Labs Online Payments Orders API for the Coverage agent. Bearer token from "
                    "POST /api/auth/v1/token, or the configured static token. "
                    "Capability 1 (new): POST /api/pay/v1/orders/{order_id}/conditional-pay pays only if the "
                    "insurer's order still carries the terms fingerprint the household approved.",
    )

    def auth(authorization: str = Header(default="")) -> None:
        token = authorization.removeprefix("Bearer ").strip()
        if not token or (token != settings.pine_static_token and not store.get(NS_TOKEN, token)):
            raise HTTPException(401, {"status": 401, "message": "You are not authenticated to perform the requested action."})

    def load(order_id: str) -> dict:
        order = store.get(NS_ORDER, order_id)
        if not order:
            raise HTTPException(404, {"code": "ORDER_NOT_FOUND", "message": f"No order with id {order_id}"})
        return order

    def settle_pending(order: dict) -> dict:
        """A payment left PENDING by the 'pending' scenario completes on the next read, as a real bank callback would."""
        if order["status"] == "PENDING":
            order["status"] = "PROCESSED"
            order["payments"][-1]["status"] = "PROCESSED"
            order["updated_at"] = _now()
            store.put(NS_ORDER, order["order_id"], order)
        return order

    @app.post("/api/auth/v1/token", tags=["auth"])
    def token(body: TokenRequest):
        if body.client_id != settings.pine_client_id or body.client_secret != settings.pine_client_secret:
            return pine_error(401, "UNAUTHORIZED", "Invalid client credentials")
        access = secrets.token_urlsafe(24)
        expires = datetime.now(timezone.utc) + timedelta(hours=1)
        store.put(NS_TOKEN, access, {"expires_at": expires.isoformat()})
        return {"access_token": access, "expires_at": expires.isoformat(timespec="seconds").replace("+00:00", "Z")}

    @app.post("/api/checkout/v1/orders", tags=["orders"], dependencies=[Depends(auth)])
    async def checkout_order(body: CreateOrder, request: Request):
        name = scenarios.take(store, "pine.orders", request)
        if (r := await scenarios.infra_failure(name, settings)) is not None:
            return r
        order = create_order(store, body)
        return {"token": secrets.token_urlsafe(16), "order_id": order["order_id"],
                "redirect_url": f"{settings.public_base_url}/pine/checkout/{order['order_id']}",
                "response_code": 200, "response_message": "Order Creation Successful."}

    @app.get("/api/pay/v1/orders/{order_id}", tags=["orders"], dependencies=[Depends(auth)])
    async def get_order(order_id: str, request: Request):
        name = scenarios.take(store, "pine.orders", request)
        if (r := await scenarios.infra_failure(name, settings)) is not None:
            return r
        return {"data": settle_pending(load(order_id))}

    @app.get("/api/pay/v1/orders/reference/{merchant_order_reference}", tags=["orders"], dependencies=[Depends(auth)])
    async def get_order_by_reference(merchant_order_reference: str, request: Request):
        name = scenarios.take(store, "pine.orders", request)
        if (r := await scenarios.infra_failure(name, settings)) is not None:
            return r
        order_id = store.get(NS_REF, merchant_order_reference)
        if not order_id:
            return pine_error(404, "ORDER_NOT_FOUND", f"No order with reference {merchant_order_reference}")
        return {"data": settle_pending(load(order_id))}

    @app.put("/api/pay/v1/orders/{order_id}/cancel", tags=["orders"], dependencies=[Depends(auth)])
    def cancel_order(order_id: str):
        order = load(order_id)
        if order["status"] not in ("CREATED", "ATTEMPTED"):
            return pine_error(422, "INVALID_ORDER_STATE", f"Order is {order['status']} and cannot be cancelled")
        order.update(status="CANCELLED", updated_at=_now())
        store.put(NS_ORDER, order_id, order)
        return {"data": order}

    @app.post("/api/pay/v1/orders/{order_id}/conditional-pay", tags=["capability: conditional payment"],
              dependencies=[Depends(auth)])
    async def conditional_pay(order_id: str, body: ConditionalPay, request: Request):
        """NEW CAPABILITY. Pays the order only if its merchant_metadata.terms_hash equals approved_terms_hash and
        its amount is within approved_amount. Otherwise nothing is charged and the reason is returned."""
        name = scenarios.take(store, "pine.pay", request)
        if (r := await scenarios.infra_failure(name, settings)) is not None:
            return r
        order = settle_pending(load(order_id))
        if order["status"] == "PROCESSED":
            last = order["payments"][-1]
            if last.get("approval_id") == body.approval_id:
                return {"data": order, "idempotent_replay": True}
            return pine_error(409, "ORDER_ALREADY_PROCESSED", "This order has already been paid")
        if order["status"] == "CANCELLED":
            return pine_error(422, "INVALID_ORDER_STATE", "Order is CANCELLED")
        order_hash = order["merchant_metadata"].get("terms_hash")
        if order_hash != body.approved_terms_hash:
            return pine_error(409, "TERMS_MISMATCH",
                              "The insurer's order carries different terms from the ones the household approved. Nothing was charged.",
                              approved_terms_hash=body.approved_terms_hash, order_terms_hash=order_hash)
        if order["order_amount"]["value"] > body.approved_amount.value:
            return pine_error(422, "AMOUNT_EXCEEDS_APPROVAL",
                              "The order amount is above the amount the household approved. Nothing was charged.",
                              approved_amount=body.approved_amount.model_dump(), order_amount=order["order_amount"])

        payment = {
            "id": f"v1-pay-{store.next_seq('pine_payment'):06d}",
            "merchant_payment_reference": body.approval_id,
            "approval_id": body.approval_id,
            "payment_method": body.payment_method,
            "payment_amount": order["order_amount"],
            "status": "PROCESSED",
            "created_at": _now(),
        }
        if name in ("payment_failed", "insufficient_funds"):
            code, message = (("INSUFFICIENT_FUNDS", "Insufficient balance in the payer account") if name == "insufficient_funds"
                             else ("PAYMENT_DECLINED", "The payment was declined by the issuing bank"))
            payment.update(status="FAILED", error_detail={"code": code, "message": message})
            order["status"] = "ATTEMPTED"   # Pine keeps the order open so the payer can retry
        elif name == "pending":
            payment["status"] = "PENDING"
            order["status"] = "PENDING"
        else:
            order["status"] = "PROCESSED"
        order["payments"].append(payment)
        order["updated_at"] = _now()
        store.put(NS_ORDER, order_id, order)
        status = 202 if order["status"] == "PENDING" else 200
        return JSONResponse({"data": order}, status_code=status)

    return app
