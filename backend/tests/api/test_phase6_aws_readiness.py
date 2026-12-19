"""Phase 6 tests: Cognito password reset / resend confirmation, DynamoDB schema/TTL/persistence, and production safety."""
import boto3
import pytest
from moto import mock_aws

from src.auth.cognito_idp import CognitoIdp
from src.repositories.dynamodb import DynamoStore, ensure_tables, verify_tables
from src.services import inventory, registry
from src.services.context import Actor, Context
from src.config import Config
from src.utils.clock import FixedClock
from tests.api.test_cognito_flow import RaisingClient, cognito_api
from tests.conftest import T0


def test_cognito_forgot_and_reset_password_flow(monkeypatch):
    api = cognito_api()
    calls = []

    class ResetClient:
        def forgot_password(self, **kw):
            calls.append(("forgot_password", kw))
            return {}

        def confirm_forgot_password(self, **kw):
            calls.append(("confirm_forgot_password", kw))
            return {}

        def resend_confirmation_code(self, **kw):
            calls.append(("resend_confirmation_code", kw))
            return {}

    api.deps.idp = CognitoIdp("ap-south-1", "client-1", client=ResetClient())

    r1 = api.post("/auth/forgot-password", {"email": "Volunteer@Example.com"})
    assert r1.status == 202 and "reset code" in r1.json["message"].lower()
    assert calls[-1][1]["Username"] == "volunteer@example.com"
    assert "ClientSecret" not in calls[-1][1]

    r2 = api.post(
        "/auth/reset-password",
        {"email": "Volunteer@Example.com", "code": "654321", "new_password": "New-Strong-Password-1"},
    )
    assert r2.status == 200 and "reset" in r2.json["message"].lower()
    assert calls[-1][1]["ConfirmationCode"] == "654321"

    r3 = api.post("/auth/resend-confirmation", {"email": "Volunteer@Example.com"})
    assert r3.status == 202


class Phase6RaisingClient(RaisingClient):
    forgot_password = confirm_forgot_password = resend_confirmation_code = RaisingClient._raise


def test_forgot_password_is_non_enumerating_and_reset_rejects_bad_codes():
    api = cognito_api()
    api.deps.idp = CognitoIdp("ap-south-1", "client-1", client=Phase6RaisingClient("UserNotFoundException"))

    # Unknown user returns identical 202 response
    assert api.post("/auth/forgot-password", {"email": "nobody@example.com"}).status == 202
    assert api.post("/auth/resend-confirmation", {"email": "nobody@example.com"}).status == 202

    # Invalid/expired reset code returns 422 without leaking AWS error text
    api.deps.idp = CognitoIdp("ap-south-1", "client-1", client=Phase6RaisingClient("ExpiredCodeException"))
    r = api.post(
        "/auth/reset-password",
        {"email": "a@b.co", "code": "000000", "new_password": "Valid-Password-123"},
    )
    assert r.status == 422 and "arn:aws" not in r.text

    # Unknown fields and short passwords rejected
    assert api.post("/auth/forgot-password", {"email": "a@b.co", "extra": 1}).status == 422
    assert api.post("/auth/reset-password", {"email": "a@b.co", "code": "123456", "new_password": "short"}).status == 422


def test_password_reset_routes_return_404_in_demo_mode(api):
    assert api.post("/auth/forgot-password", {"email": "a@b.co"}).status == 404
    assert api.post("/auth/reset-password", {"email": "a@b.co", "code": "123456", "new_password": "Password123!"}).status == 404
    assert api.post("/auth/resend-confirmation", {"email": "a@b.co"}).status == 404


def test_dynamodb_ensure_tables_enables_ttl_and_persists_across_store_instances(monkeypatch):
    for k, v in {"AWS_ACCESS_KEY_ID": "test", "AWS_SECRET_ACCESS_KEY": "test", "AWS_DEFAULT_REGION": "ap-south-1"}.items():
        monkeypatch.setenv(k, v)

    with mock_aws():
        client = boto3.client("dynamodb", region_name="ap-south-1")
        ensure_tables(client, "p6")

        report = verify_tables(client, "p6")
        assert len(report) == 11
        assert all(info["exists"] and info["missing_gsis"] == [] for info in report.values())

        ttl = client.describe_time_to_live(TableName="p6-idempotency")["TimeToLiveDescription"]
        assert ttl["TimeToLiveStatus"] in ("ENABLED", "ENABLING")
        assert ttl["AttributeName"] == "ttl"

        # Verify data persists across two separate DynamoStore instances
        store1 = DynamoStore(client, "p6")
        ctx1 = Context(store1, FixedClock(T0), Config(store_backend="dynamodb", table_prefix="p6"))
        admin = Actor("adm_p6", "admin")
        centre = registry.create_centre(
            ctx1,
            admin,
            {
                "name": "AWS Persistent Depot",
                "address": "10 Cloud Rd",
                "city": "Chennai",
                "lat": 13.08,
                "lng": 80.27,
                "contact_name": "Kiran",
                "contact_phone": "+91 90000 00000",
            },
        )
        don = inventory.register_donation(
            ctx1,
            admin,
            {"centre_id": centre["id"], "category": "blankets", "quantity": 15, "condition": "new"},
        )

        store2 = DynamoStore(client, "p6")
        loaded = store2.get("donations", don["id"])
        assert loaded is not None and loaded["qty_available"] == 15
        assert len(store2.query("donations", "centre_id", centre["id"])) == 1
