"""Application errors. `status` maps to an HTTP status in the API layer (Phase 4)."""


class AppError(Exception):
    status, code = 400, "bad_request"

    def __init__(self, message: str, **details):
        super().__init__(message)
        self.message, self.details = message, details

    def to_dict(self) -> dict:
        err = {"code": self.code, "message": self.message}
        if self.details:
            err["details"] = self.details
        return {"error": err}


class ValidationError(AppError): status, code = 422, "validation_error"
class NotFound(AppError): status, code = 404, "not_found"
class Forbidden(AppError): status, code = 403, "forbidden"
class Conflict(AppError): status, code = 409, "conflict"
class InsufficientStock(Conflict): code = "insufficient_stock"
class RequestNotOpen(Conflict): code = "request_not_open"
class InvalidTransition(Conflict): code = "invalid_transition"
class IdempotencyConflict(Conflict): code = "idempotency_key_reused"
class ConcurrencyError(Conflict): code = "concurrent_update"


class BadRequest(AppError): status, code = 400, "bad_request"
class Unauthenticated(AppError):
    status, code = 401, "unauthenticated"

    def __init__(self, message: str = "Authentication required", code: str = "unauthenticated"):
        super().__init__(message)
        self.code = code


class PayloadTooLarge(AppError): status, code = 413, "payload_too_large"
class UnsupportedMediaType(AppError): status, code = 415, "unsupported_media_type"
class MethodNotAllowed(AppError): status, code = 405, "method_not_allowed"
class TooManyRequests(AppError): status, code = 429, "rate_limited"
class ServiceUnavailable(AppError): status, code = 503, "service_unavailable"
