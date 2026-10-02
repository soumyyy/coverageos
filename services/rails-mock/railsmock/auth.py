"""API-key check for our custom connectors. AgenticOrg's generic connector may send the key as x-api-key,
Authorization: Bearer <key>, Authorization: ApiKey <key>, api-key, or ?api_key=; accept any of them."""
import hmac

from fastapi import HTTPException, Request


def api_key_dependency(expected: str):
    def check(request: Request) -> None:
        h = request.headers
        auth = h.get("authorization", "")
        scheme, _, value = auth.partition(" ")
        candidates = [h.get("x-api-key", ""), h.get("api-key", ""), h.get("x-api-token", ""),
                      value if scheme.lower() in ("bearer", "apikey", "api-key", "token") else auth,
                      request.query_params.get("api_key", "")]
        if not expected or not any(c and hmac.compare_digest(c, expected) for c in candidates):
            raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Missing or invalid API key"})
    return check
