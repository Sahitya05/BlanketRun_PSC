from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, model_validator

from app.db.models import REGISTRABLE_ROLES, UserRole


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    phone: str = Field(min_length=7, max_length=40)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str
    role: UserRole
    accepted_terms: bool

    @model_validator(mode="after")
    def validate_register(self) -> "RegisterRequest":
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match")
        if not self.accepted_terms:
            raise ValueError("Terms and conditions must be accepted")
        if self.role not in REGISTRABLE_ROLES:
            raise ValueError("This role cannot be selected during registration")
        return self


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class MeResponse(BaseModel):
    id: str
    full_name: str
    email: EmailStr
    phone: str
    role: UserRole
    email_verified: bool
    onboarding_complete: bool
    created_at: datetime


class MessageResponse(BaseModel):
    message: str


class VerifyEmailRequest(BaseModel):
    token: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str

    @model_validator(mode="after")
    def passwords_match(self) -> "ResetPasswordRequest":
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match")
        return self


class RefreshRequest(BaseModel):
    refresh_token: str
