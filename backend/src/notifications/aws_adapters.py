"""AWS SES and SNS adapters using IAM roles (never embedded credentials)."""
from typing import Optional

from botocore.exceptions import ClientError

from .providers import EmailProvider, PermanentProviderError, SmsProvider, TransientProviderError

_TRANSIENT_CODES = {
    "Throttling",
    "ThrottlingException",
    "TooManyRequestsException",
    "ServiceUnavailable",
    "InternalFailure",
    "InternalError",
}


class SesEmailProvider(EmailProvider):
    def __init__(self, region: str, sender_email: str, client=None):
        self.region = region
        self.sender_email = sender_email
        if client is None:
            import boto3
            client = boto3.client("ses", region_name=region)
        self.client = client

    def send_email(self, to_email: str, subject: str, body: str) -> str:
        if not to_email or "@" not in to_email:
            raise PermanentProviderError("Invalid email address")
        try:
            res = self.client.send_email(
                Source=self.sender_email,
                Destination={"ToAddresses": [to_email]},
                Message={
                    "Subject": {"Data": subject, "Charset": "UTF-8"},
                    "Body": {"Text": {"Data": body, "Charset": "UTF-8"}},
                },
            )
            return str(res.get("MessageId", ""))
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "")
            status = e.response.get("ResponseMetadata", {}).get("HTTPStatusCode", 500)
            if code in _TRANSIENT_CODES or status >= 500:
                raise TransientProviderError(f"SES transient failure: {code}") from e
            raise PermanentProviderError(f"SES rejected message: {code}") from e


class SnsSmsProvider(SmsProvider):
    def __init__(self, region: str, topic_arn: Optional[str] = None, client=None):
        self.region = region
        self.topic_arn = topic_arn
        if client is None:
            import boto3
            client = boto3.client("sns", region_name=region)
        self.client = client

    def send_sms(self, phone_number: str, message: str) -> str:
        if not phone_number or len(phone_number.strip()) < 7:
            raise PermanentProviderError("Invalid phone number")
        try:
            res = self.client.publish(
                PhoneNumber=phone_number.strip(),
                Message=message[:160],
                MessageAttributes={
                    "AWS.SNS.SMS.SMSType": {"DataType": "String", "StringValue": "Transactional"}
                },
            )
            return str(res.get("MessageId", ""))
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "")
            status = e.response.get("ResponseMetadata", {}).get("HTTPStatusCode", 500)
            if code in _TRANSIENT_CODES or status >= 500:
                raise TransientProviderError(f"SNS transient failure: {code}") from e
            raise PermanentProviderError(f"SNS rejected message: {code}") from e
