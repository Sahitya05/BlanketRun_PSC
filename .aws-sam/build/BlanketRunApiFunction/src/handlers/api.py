"""AWS Lambda entry point (API Gateway REST proxy + scheduled expiry sweep)."""
import logging
import os

from ..api import routes  # noqa: F401  (registers routes)
from ..api.app import build_deps, handle_event
from ..config import Config
from ..services import reservations

logging.getLogger().setLevel(os.environ.get("LOG_LEVEL", "INFO"))
_deps = None


def _get_deps():
    global _deps
    if _deps is None:  # reused across warm invocations
        _deps = build_deps(Config.from_env())
    return _deps


def lambda_handler(event, context=None):
    deps = _get_deps()
    if "httpMethod" not in event and event.get("source") == "aws.events":   # EventBridge schedule (cannot be sent via API Gateway)
        return {"expired": reservations.expire_due(deps.ctx)}
    return handle_event(event, deps)
