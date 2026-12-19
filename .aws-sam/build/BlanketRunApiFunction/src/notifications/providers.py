"""Channel provider interfaces, local development outbox, and retry dispatcher (no AWS SDK imports)."""
import logging
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Callable, Optional

log = logging.getLogger("blanketrun.notifications")


class ProviderError(Exception):
    """Base error raised by notification channel providers."""


class TransientProviderError(ProviderError):
    """Temporary outage or throttling; safe to retry."""


class PermanentProviderError(ProviderError):
    """Invalid recipient or rejected payload; retrying will not succeed."""


class EmailProvider(ABC):
    @abstractmethod
    def send_email(self, to_email: str, subject: str, body: str) -> str:
        """Send an email and return a provider message ID."""


class SmsProvider(ABC):
    @abstractmethod
    def send_sms(self, phone_number: str, message: str) -> str:
        """Send an SMS and return a provider message ID."""


@dataclass
class OutboxRecord:
    channel: str
    recipient: str
    subject: Optional[str]
    message: str
    message_id: str


class LocalOutboxProvider(EmailProvider, SmsProvider):
    """In-memory local development/testing outbox. Never sends real emails or SMS."""

    def __init__(self):
        self._lock = threading.Lock()
        self.emails: list[OutboxRecord] = []
        self.sms_messages: list[OutboxRecord] = []
        self._counter = 0

    def _next_id(self, prefix: str) -> str:
        with self._lock:
            self._counter += 1
            return f"{prefix}-{self._counter:06d}"

    def send_email(self, to_email: str, subject: str, body: str) -> str:
        if not to_email or "@" not in to_email:
            raise PermanentProviderError("Invalid recipient email address")
        msg_id = self._next_id("local-email")
        with self._lock:
            self.emails.append(OutboxRecord("email", to_email, subject, body, msg_id))
        return msg_id

    def send_sms(self, phone_number: str, message: str) -> str:
        if not phone_number or len(phone_number.strip()) < 7:
            raise PermanentProviderError("Invalid recipient phone number")
        msg_id = self._next_id("local-sms")
        with self._lock:
            self.sms_messages.append(OutboxRecord("sms", phone_number, None, message, msg_id))
        return msg_id


@dataclass
class ChannelAttemptResult:
    status: str  # sent | skipped | failed
    attempts: int = 0
    message_id: Optional[str] = None
    error: Optional[str] = None


class RetryDispatcher:
    """Executes email/SMS deliveries with bounded exponential backoff on transient failures."""

    def __init__(
        self,
        email_provider: Optional[EmailProvider] = None,
        sms_provider: Optional[SmsProvider] = None,
        max_retries: int = 3,
        sleep_fn: Callable[[float], None] = time.sleep,
    ):
        self.email_provider = email_provider
        self.sms_provider = sms_provider
        self.max_retries = max(0, max_retries)
        self._sleep = sleep_fn

    def _run_with_retry(self, fn: Callable[[], str], channel: str, notification_id: str) -> ChannelAttemptResult:
        attempts = 0
        while True:
            attempts += 1
            try:
                msg_id = fn()
                return ChannelAttemptResult(status="sent", attempts=attempts, message_id=msg_id)
            except TransientProviderError as e:
                if attempts <= self.max_retries:
                    delay = min(0.5, 0.05 * (2 ** (attempts - 1)))
                    self._sleep(delay)
                    continue
                log.warning("notification=%s channel=%s failed after %d attempts: %s", notification_id, channel, attempts, type(e).__name__)
                return ChannelAttemptResult(status="failed", attempts=attempts, error="Temporary provider failure after retries")
            except PermanentProviderError as e:
                log.warning("notification=%s channel=%s permanent failure: %s", notification_id, channel, e)
                return ChannelAttemptResult(status="failed", attempts=attempts, error=str(e))
            except Exception as e:  # noqa: BLE001 - never crash core business workflows on notification failure
                log.warning("notification=%s channel=%s unexpected error: %s", notification_id, channel, type(e).__name__)
                return ChannelAttemptResult(status="failed", attempts=attempts, error="Notification delivery error")

    def dispatch_email(self, notification_id: str, to_email: Optional[str], subject: str, body: str) -> ChannelAttemptResult:
        if not self.email_provider or not to_email or to_email.endswith(".invalid"):
            return ChannelAttemptResult(status="skipped")
        return self._run_with_retry(lambda: self.email_provider.send_email(to_email, subject, body), "email", notification_id)

    def dispatch_sms(self, notification_id: str, phone: Optional[str], message: str) -> ChannelAttemptResult:
        if not self.sms_provider or not phone:
            return ChannelAttemptResult(status="skipped")
        return self._run_with_retry(lambda: self.sms_provider.send_sms(phone, message), "sms", notification_id)
