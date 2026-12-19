import logging
import smtplib
from email.message import EmailMessage

from app.config import get_settings

logger = logging.getLogger("blanketrun.email")


def send_email(to_address: str, subject: str, body: str) -> None:
    settings = get_settings()
    if not settings.smtp_host:
        logger.info("EMAIL (console) to=%s subject=%s\n%s", to_address, subject, body)
        print(f"[BlanketRun email] to={to_address} subject={subject}\n{body}")
        return

    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = to_address
    message["Subject"] = subject
    message.set_content(body)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
        smtp.starttls()
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password)
        smtp.send_message(message)
