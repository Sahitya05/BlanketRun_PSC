"""Thin Cognito (cognito-idp) wrapper for register / confirm / login / refresh / logout.
Uses the app client WITHOUT a secret and unsigned requests, so no AWS credentials are ever needed or stored.
Cognito errors are translated to safe, non-enumerating API errors."""
from botocore.exceptions import ClientError

from ..utils.errors import ServiceUnavailable, TooManyRequests, Unauthenticated, ValidationError


class CognitoIdp:
    def __init__(self, region: str, client_id: str, client=None):
        self.client_id = client_id
        if client is None:
            import boto3
            from botocore import UNSIGNED
            from botocore.config import Config as BotoConfig
            client = boto3.client("cognito-idp", region_name=region, config=BotoConfig(signature_version=UNSIGNED, connect_timeout=3, read_timeout=5, retries={"max_attempts": 2}))
        self.client = client

    def _call(self, fn, **kw):
        try:
            return fn(**kw)
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "")
            if code in ("TooManyRequestsException", "LimitExceededException"):
                raise TooManyRequests("Too many attempts; please wait and try again")
            if code in ("NotAuthorizedException", "UserNotFoundException", "UserNotConfirmedException"):
                raise Unauthenticated("Incorrect email or password", code="invalid_credentials")
            if code in ("CodeMismatchException", "ExpiredCodeException"):
                raise ValidationError("The confirmation code is invalid or has expired", field="code")
            if code == "InvalidPasswordException":
                raise ValidationError("Password does not meet the requirements", field="password")
            if code in ("InvalidParameterException", "UsernameExistsException"):
                raise _Swallow(code)
            raise ServiceUnavailable("The authentication service is temporarily unavailable")

    def sign_up(self, email: str, password: str, name: str) -> None:
        try:
            self._call(self.client.sign_up, ClientId=self.client_id, Username=email, Password=password,
                       UserAttributes=[{"Name": "email", "Value": email}, {"Name": "name", "Value": name}])
        except _Swallow as s:
            if s.code == "InvalidParameterException":
                raise ValidationError("Please check your email address and password", field="email")
            # UsernameExists: respond exactly like success so accounts cannot be enumerated

    def confirm(self, email: str, code: str) -> None:
        try:
            self._call(self.client.confirm_sign_up, ClientId=self.client_id, Username=email, ConfirmationCode=code)
        except _Swallow:
            raise ValidationError("The confirmation code is invalid or has expired", field="code")

    def login(self, email: str, password: str) -> dict:
        try:
            r = self._call(self.client.initiate_auth, ClientId=self.client_id, AuthFlow="USER_PASSWORD_AUTH",
                           AuthParameters={"USERNAME": email, "PASSWORD": password})
        except _Swallow:
            raise Unauthenticated("Incorrect email or password", code="invalid_credentials")
        a = r.get("AuthenticationResult")
        if not a:  # a challenge (e.g. MFA) this API does not implement
            raise Unauthenticated("Additional sign-in verification is required", code="challenge_required")
        return {"access_token": a["AccessToken"], "refresh_token": a.get("RefreshToken"), "expires_in": a["ExpiresIn"], "token_type": "Bearer"}

    def refresh(self, refresh_token: str) -> dict:
        try:
            r = self._call(self.client.initiate_auth, ClientId=self.client_id, AuthFlow="REFRESH_TOKEN_AUTH", AuthParameters={"REFRESH_TOKEN": refresh_token})
        except _Swallow:
            raise Unauthenticated("Session expired; please sign in again", code="invalid_token")
        a = r["AuthenticationResult"]
        return {"access_token": a["AccessToken"], "expires_in": a["ExpiresIn"], "token_type": "Bearer"}

    def sign_out(self, access_token: str) -> None:
        try:
            self._call(self.client.global_sign_out, AccessToken=access_token)
        except (_Swallow, Unauthenticated):
            pass  # best effort: signing out an already expired/revoked session is the desired end state

    def resend_confirmation(self, email: str) -> None:
        try:
            self._call(self.client.resend_confirmation_code, ClientId=self.client_id, Username=email)
        except (_Swallow, Unauthenticated):
            pass  # non-enumerating: same 202 response whether account exists/confirmed or not

    def forgot_password(self, email: str) -> None:
        try:
            self._call(self.client.forgot_password, ClientId=self.client_id, Username=email)
        except (_Swallow, Unauthenticated):
            pass  # non-enumerating: never disclose whether an email is registered

    def confirm_forgot_password(self, email: str, code: str, new_password: str) -> None:
        try:
            self._call(
                self.client.confirm_forgot_password,
                ClientId=self.client_id,
                Username=email,
                ConfirmationCode=code,
                Password=new_password,
            )
        except (_Swallow, Unauthenticated):
            raise ValidationError("The reset code is invalid or has expired", field="code")


class _Swallow(Exception):
    def __init__(self, code):
        self.code = code
