class GateError(Exception):
    """Base class. `code` maps to the API error code (master spec section 10)."""
    code = "GATE_ERROR"
    http_status = 400

class TermsNotVerified(GateError):
    code = "TERMS_NOT_VERIFIED"

class CandidateNotEligible(GateError):
    code = "CANDIDATE_NOT_ELIGIBLE"

class UnacknowledgedUnknowns(GateError):
    code = "UNACKNOWLEDGED_UNKNOWNS"

    def __init__(self, codes: list[str]):
        super().__init__("unacknowledged unknowns: " + ", ".join(codes))
        self.codes = codes

class PolicyholderNotConfirmed(GateError):
    code = "POLICYHOLDER_NOT_CONFIRMED"

class IllegalTransition(GateError):
    code = "ILLEGAL_TRANSITION"
    http_status = 409

class ExecuteInProgress(GateError):
    code = "EXECUTE_IN_PROGRESS"
    http_status = 409

class ConsentNotGranted(GateError):
    code = "CONSENT_NOT_GRANTED"
    http_status = 409

class MandateNotActive(GateError):
    code = "MANDATE_NOT_ACTIVE"
    http_status = 409

class UnknownApproval(GateError):
    code = "APPROVAL_NOT_FOUND"
    http_status = 404

class GateTokenInvalid(GateError):
    code = "GATE_TOKEN_INVALID"
    http_status = 403

    def __init__(self, reason: str):
        super().__init__(f"gate token invalid: {reason}")
        self.reason = reason
