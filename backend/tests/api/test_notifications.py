"""Phase 7 tests: notification events, idempotency, retries, preferences, IDOR, SES/SNS mock adapters, and E2E API workflow."""
import boto3
from botocore.exceptions import ClientError
from moto import mock_aws
import pytest

from src.models.enums import NotificationEvent as E
from src.notifications.aws_adapters import SesEmailProvider, SnsSmsProvider
from src.notifications.providers import LocalOutboxProvider, PermanentProviderError, RetryDispatcher, TransientProviderError
from src.repositories.dynamodb import DynamoStore, ensure_tables
from src.services import notifications
from src.services.context import Actor, Context
from src.config import Config
from src.repositories.memory import MemoryStore
from src.utils.clock import FixedClock
from tests.api.conftest import seed_user
from tests.api.test_cognito_flow import cognito_api
from tests.conftest import T0
from tests.unit.test_jwt import mint


def test_end_to_end_notification_events_and_api_endpoints(api):
    st = api.deps.ctx.store
    outbox = LocalOutboxProvider()
    api.deps.ctx.notifier = RetryDispatcher(email_provider=outbox, sms_provider=outbox, max_retries=2, sleep_fn=lambda _: None)

    seed_user(st, "adm", "admin")
    seed_user(st, "vol0", "volunteer")
    seed_user(st, "vol1", "volunteer")
    # Give real-looking emails + SMS phone to test local outbox dispatch
    st.update("users", "adm", {"email": "admin@blanketrun.org"})
    st.update("users", "vol0", {"email": "vol0@blanketrun.org", "phone": "+919876500001"})

    c = api.post("/centres", dict(name="North Hub", address="1 Rd", city="Vellore", lat=12.97, lng=79.14, contact_name="C", contact_phone="+91 1"), "adm").json
    s = api.post("/shelters", dict(name="Hope Shelter", address="2 Rd", city="Vellore", lat=12.95, lng=79.13, contact_name="S", contact_phone="+91 2"), "adm").json
    seed_user(st, "cm", "centre_manager", centre_id=c["id"])
    seed_user(st, "sm", "shelter_manager", shelter_id=s["id"])
    st.update("users", "cm", {"email": "cm@blanketrun.org"})
    st.update("users", "sm", {"email": "sm@blanketrun.org", "phone": "+919876500002"})

    # Enable SMS for sm
    pref_res = api.put("/notifications/preferences", {"sms": True, "phone": "+919876500002"}, "sm")
    assert pref_res.status == 200 and pref_res.json["sms"] is True

    # 1 & 2 & 3: Donation, Shelter Request, Matching Donation Found
    don = api.post("/donations", {"category": "blankets", "quantity": 10, "condition": "new"}, "cm").json
    req = api.post("/requests", {"category": "blankets", "quantity": 8, "urgency": "critical"}, "sm").json

    # 4: Reservation Claimed
    claim_res = api.post(
        "/reservations",
        {"donation_id": don["id"], "request_id": req["id"], "qty": 8},
        "vol0",
        headers={"Idempotency-Key": "p7-claim-0001"},
    ).json
    dlv_id = claim_res["delivery"]["id"]

    # 7, 8, 9: Pickup, In Transit, Delivered
    assert api.post(f"/deliveries/{dlv_id}/pickup", user="vol0").status == 200
    assert api.post(f"/deliveries/{dlv_id}/transit", user="vol0").status == 200
    assert api.post(f"/deliveries/{dlv_id}/deliver", user="vol0").status == 200

    # 11: Delivery Discrepancy (received 6 of 8)
    assert api.post(f"/deliveries/{dlv_id}/receipt", {"received_qty": 6, "note": "2 damp"}, "sm").status == 200

    # 5 & 6: Reservation Cancel and Expiry on a second claim
    req2 = api.post("/requests", {"category": "blankets", "quantity": 2, "urgency": "low"}, "sm").json
    c2 = api.post(
        "/reservations",
        {"donation_id": don["id"], "request_id": req2["id"], "qty": 1},
        "vol0",
        headers={"Idempotency-Key": "p7-claim-0002"},
    ).json
    assert api.post(f"/reservations/{c2['reservation']['id']}/cancel", {"reason": "test"}, "vol0").status == 200

    c3 = api.post(
        "/reservations",
        {"donation_id": don["id"], "request_id": req2["id"], "qty": 1},
        "vol0",
        headers={"Idempotency-Key": "p7-claim-0003"},
    ).json
    api.deps.ctx.clock.advance(minutes=65)
    assert api.post("/admin/expire-reservations", user="adm").json["expired"] == [c3["reservation"]["id"]]

    # Verify events received by admin + vol0
    adm_notifs = api.get("/notifications", "adm", query={"limit": "100"}).json
    adm_events = {n["event_type"] for n in adm_notifs["items"]}
    assert {
        E.NEW_DONATION.value,
        E.NEW_SHELTER_REQUEST.value,
        E.RESERVATION_CLAIMED.value,
        E.PICKUP_CONFIRMED.value,
        E.DELIVERY_IN_TRANSIT.value,
        E.DELIVERY_COMPLETED.value,
        E.DELIVERY_DISCREPANCY.value,
        E.RESERVATION_CANCELLED.value,
        E.RESERVATION_EXPIRED.value,
    } <= adm_events

    sm_events = {n["event_type"] for n in api.get("/notifications", "sm", query={"limit": "100"}).json["items"]}
    assert E.MATCHING_DONATION_FOUND.value in sm_events

    # Verify local outbox captured emails and SMS without real AWS calls
    assert any(e.recipient == "admin@blanketrun.org" for e in outbox.emails)
    assert any(s.recipient == "+919876500002" for s in outbox.sms_messages)

    # Verify read/unread, mark read, mark all read, and IDOR protection
    vol0_res = api.get("/notifications", "vol0").json
    assert vol0_res["unread_count"] > 0 and vol0_res["items"]
    first_id = vol0_res["items"][0]["id"]

    # IDOR: vol1 cannot read or mark read vol0's notification (404)
    assert api.get(f"/notifications/{first_id}", "vol1").status == 404
    assert api.post(f"/notifications/{first_id}/read", user="vol1").status == 404
    assert api.get("/notifications", "vol1").json["items"] == []

    # Owner marks one read, then marks all read
    marked = api.post(f"/notifications/{first_id}/read", user="vol0")
    assert marked.status == 200 and marked.json["read"] is True and marked.json["read_at"]
    assert api.get("/notifications", "vol0", query={"unread_only": "true"}).json["unread_count"] == vol0_res["unread_count"] - 1

    all_read = api.post("/notifications/read-all", user="vol0")
    assert all_read.status == 200 and all_read.json["updated"] == vol0_res["unread_count"] - 1
    assert api.get("/notifications", "vol0", query={"unread_only": "true"}).json["items"] == []


def test_receipt_confirmed_and_account_confirmed_notifications(api):
    st = api.deps.ctx.store
    seed_user(st, "adm", "admin")
    seed_user(st, "vol0", "volunteer")
    c = api.post("/centres", dict(name="C1", address="1", city="V", lat=12.9, lng=79.1, contact_name="C", contact_phone="1"), "adm").json
    s = api.post("/shelters", dict(name="S1", address="2", city="V", lat=12.9, lng=79.1, contact_name="S", contact_phone="2"), "adm").json
    seed_user(st, "cm", "centre_manager", centre_id=c["id"])
    seed_user(st, "sm", "shelter_manager", shelter_id=s["id"])

    don = api.post("/donations", {"category": "socks", "quantity": 5, "condition": "new"}, "cm").json
    req = api.post("/requests", {"category": "socks", "quantity": 5, "urgency": "high"}, "sm").json
    dlv_id = api.post("/reservations", {"donation_id": don["id"], "request_id": req["id"], "qty": 5}, "vol0", headers={"Idempotency-Key": "p7-rcpt-0001"}).json["delivery"]["id"]
    api.post(f"/deliveries/{dlv_id}/pickup", user="vol0")
    api.post(f"/deliveries/{dlv_id}/transit", user="vol0")
    api.post(f"/deliveries/{dlv_id}/deliver", user="vol0")
    api.post(f"/deliveries/{dlv_id}/receipt", {"received_qty": 5}, "sm")

    vol_events = {n["event_type"] for n in api.get("/notifications", "vol0").json["items"]}
    assert E.RECEIPT_CONFIRMED.value in vol_events

    # Cognito account confirmation & first-login provisioning triggers account_confirmed
    c_api = cognito_api()
    tok = mint(sub="cognito-sub-77", username="cognito-sub-77", email="newvol@example.org")
    assert c_api.get("/me", token=tok).status == 200
    c_notifs = c_api.get("/notifications", token=tok).json["items"]
    assert [n["event_type"] for n in c_notifs] == [E.ACCOUNT_CONFIRMED.value]


def test_duplicate_prevention_retry_policy_and_failure_logging(caplog):
    store = MemoryStore()
    outbox = LocalOutboxProvider()
    calls = {"email": 0}

    class FlakyEmailProvider:
        def send_email(self, to_email, subject, body):
            calls["email"] += 1
            if calls["email"] < 3:
                raise TransientProviderError("throttled")
            return outbox.send_email(to_email, subject, body)

    dispatcher = RetryDispatcher(email_provider=FlakyEmailProvider(), sms_provider=outbox, max_retries=3, sleep_fn=lambda _: None)
    ctx = Context(store, FixedClock(T0), Config(), notifier=dispatcher)
    store.create("users", {"id": "u1", "name": "U1", "email": "u1@example.org", "role": "volunteer", "active": True, "created_at": "2026-12-17T00:00:00Z"})

    # First emit retries twice and succeeds on 3rd attempt
    res1 = notifications.emit(
        ctx,
        event_type=E.NEW_DONATION.value,
        entity_type="donation",
        entity_id="don_1",
        recipients=["u1"],
        data={"category": "blankets", "quantity": 5, "access_token": "eyJabc.def.ghi"},
        dedupe_key="dup-key-1",
    )
    assert len(res1) == 1
    assert res1[0]["delivery_status"] == "sent"
    assert res1[0]["channels"]["email"]["attempts"] == 3
    assert "eyJabc" not in str(res1[0])  # sensitive token scrubbed

    # Duplicate emit with same dedupe_key must NOT send email again
    res2 = notifications.emit(
        ctx,
        event_type=E.NEW_DONATION.value,
        entity_type="donation",
        entity_id="don_1",
        recipients=["u1"],
        data={"category": "blankets", "quantity": 5},
        dedupe_key="dup-key-1",
    )
    assert len(res2) == 1 and calls["email"] == 3 and len(outbox.emails) == 1

    # Permanent failure logs warning and marks delivery_status="failed" without raising
    class BrokenSms:
        def send_sms(self, phone, msg):
            raise PermanentProviderError("invalid phone")

    store.update("users", "u1", {"phone": "+919999999999", "notification_preferences": {"in_app": True, "email": False, "sms": True}})
    ctx.notifier = RetryDispatcher(email_provider=outbox, sms_provider=BrokenSms(), max_retries=2, sleep_fn=lambda _: None)
    res3 = notifications.emit(
        ctx,
        event_type=E.DELIVERY_DISCREPANCY.value,
        entity_type="delivery",
        entity_id="dlv_9",
        recipients=["u1"],
        data={"category": "blankets", "qty": 5, "received_qty": 3},
        dedupe_key="fail-key-1",
    )
    assert res3[0]["delivery_status"] == "failed"
    assert res3[0]["channels"]["sms"]["status"] == "failed"
    assert "permanent failure" in caplog.text


def test_preferences_validation_enforcement_and_mandatory_events(api):
    st = api.deps.ctx.store
    outbox = LocalOutboxProvider()
    api.deps.ctx.notifier = RetryDispatcher(email_provider=outbox, sms_provider=outbox, max_retries=1, sleep_fn=lambda _: None)
    seed_user(st, "vol0", "volunteer")
    st.update("users", "vol0", {"email": "vol0@example.org"})

    # Reject unknown fields, unknown events, invalid types
    assert api.put("/notifications/preferences", {"user_id": "other"}, "vol0").status == 422
    assert api.put("/notifications/preferences", {"events": {"fake_event": False}}, "vol0").status == 422
    assert api.put("/notifications/preferences", {"email": "yes"}, "vol0").status == 422

    # Opt out of email and new_donation, try opting out of mandatory account_confirmed
    updated = api.put(
        "/notifications/preferences",
        {"in_app": True, "email": False, "events": {"new_donation": False, "account_confirmed": False}},
        "vol0",
    ).json
    assert updated["email"] is False
    assert updated["events"]["new_donation"] is False
    assert updated["events"]["account_confirmed"] is True  # mandatory event stays forced True

    # Emitting new_donation is skipped for vol0
    out_skip = notifications.emit(
        api.deps.ctx,
        event_type=E.NEW_DONATION.value,
        entity_type="donation",
        entity_id="don_x",
        recipients=["vol0"],
        data={"category": "blankets", "quantity": 2},
        dedupe_key="pref-skip-1",
    )
    assert out_skip == []

    # Mandatory account_confirmed still delivers in-app and email
    notifications.notify_account_confirmed(api.deps.ctx, user_id="vol0")
    assert len(api.get("/notifications", "vol0").json["items"]) == 1
    assert len(outbox.emails) == 1


def test_aws_ses_and_sns_mock_adapters():
    class FakeSes:
        def __init__(self, exc=None):
            self.calls = []
            self.exc = exc

        def send_email(self, **kw):
            self.calls.append(kw)
            if self.exc:
                raise self.exc
            return {"MessageId": "ses-123"}

    class FakeSns:
        def __init__(self, exc=None):
            self.calls = []
            self.exc = exc

        def publish(self, **kw):
            self.calls.append(kw)
            if self.exc:
                raise self.exc
            return {"MessageId": "sns-456"}

    ses = FakeSes()
    assert SesEmailProvider("ap-south-1", "noreply@blanketrun.org", client=ses).send_email("u@example.org", "Hi", "Body") == "ses-123"
    assert ses.calls[0]["Source"] == "noreply@blanketrun.org"

    sns = FakeSns()
    assert SnsSmsProvider("ap-south-1", client=sns).send_sms("+919876543210", "Hello") == "sns-456"
    assert sns.calls[0]["PhoneNumber"] == "+919876543210"

    throttle = ClientError({"Error": {"Code": "Throttling"}, "ResponseMetadata": {"HTTPStatusCode": 429}}, "op")
    rejected = ClientError({"Error": {"Code": "MessageRejected"}, "ResponseMetadata": {"HTTPStatusCode": 400}}, "op")

    with pytest.raises(TransientProviderError):
        SesEmailProvider("ap-south-1", "noreply@blanketrun.org", client=FakeSes(throttle)).send_email("u@example.org", "S", "B")
    with pytest.raises(PermanentProviderError):
        SesEmailProvider("ap-south-1", "noreply@blanketrun.org", client=FakeSes(rejected)).send_email("u@example.org", "S", "B")
    with pytest.raises(TransientProviderError):
        SnsSmsProvider("ap-south-1", client=FakeSns(throttle)).send_sms("+919876543210", "M")


def test_dynamodb_notification_persistence_across_restarts(monkeypatch):
    for k, v in {"AWS_ACCESS_KEY_ID": "test", "AWS_SECRET_ACCESS_KEY": "test", "AWS_DEFAULT_REGION": "ap-south-1"}.items():
        monkeypatch.setenv(k, v)

    with mock_aws():
        client = boto3.client("dynamodb", region_name="ap-south-1")
        ensure_tables(client, "p7ddb")

        store1 = DynamoStore(client, "p7ddb")
        ctx1 = Context(store1, FixedClock(T0), Config(store_backend="dynamodb", table_prefix="p7ddb"))
        store1.create("users", {"id": "u_a", "name": "A", "email": "a@example.org", "role": "volunteer", "active": True, "created_at": "2026-12-17T00:00:00Z"})
        store1.create("users", {"id": "u_b", "name": "B", "email": "b@example.org", "role": "volunteer", "active": True, "created_at": "2026-12-17T00:00:00Z"})

        created = notifications.emit(
            ctx1,
            event_type=E.RESERVATION_CLAIMED.value,
            entity_type="reservation",
            entity_id="res_ddb",
            recipients=["u_a"],
            data={"category": "blankets", "qty": 4, "centre_name": "C", "shelter_name": "S"},
            dedupe_key="ddb-persist-1",
        )
        assert len(created) == 1
        nid = created[0]["id"]

        # Simulate process restart with a fresh DynamoStore instance
        store2 = DynamoStore(client, "p7ddb")
        ctx2 = Context(store2, FixedClock(T0), Config(store_backend="dynamodb", table_prefix="p7ddb"))
        actor_a = Actor("u_a", "volunteer")
        actor_b = Actor("u_b", "volunteer")

        rows, unread = notifications.list_my_notifications(ctx2, actor_a)
        assert unread == 1 and len(rows) == 1 and rows[0]["id"] == nid

        # Cross-user IDOR returns NotFound
        from src.utils.errors import NotFound
        with pytest.raises(NotFound):
            notifications.get_my_notification(ctx2, actor_b, nid)
        with pytest.raises(NotFound):
            notifications.mark_read(ctx2, actor_b, nid)

        # Duplicate event across restart is still rejected idempotently
        dup = notifications.emit(
            ctx2,
            event_type=E.RESERVATION_CLAIMED.value,
            entity_type="reservation",
            entity_id="res_ddb",
            recipients=["u_a"],
            data={"category": "blankets", "qty": 4},
            dedupe_key="ddb-persist-1",
        )
        assert len(dup) == 1 and len(notifications.list_my_notifications(ctx2, actor_a)[0]) == 1

        notifications.mark_read(ctx2, actor_a, nid)
        store3 = DynamoStore(client, "p7ddb")
        ctx3 = Context(store3, FixedClock(T0), Config(store_backend="dynamodb", table_prefix="p7ddb"))
        rows3, unread3 = notifications.list_my_notifications(ctx3, actor_a)
        assert unread3 == 0 and rows3[0]["read"] is True


def test_notification_security_auth_phone_validation_and_pii_scrubbing(api):
    st = api.deps.ctx.store
    seed_user(st, "vol0", "volunteer")

    # Anonymous calls must all return 401
    for method, path in [
        ("GET", "/notifications"),
        ("GET", "/notifications/ntf_1"),
        ("POST", "/notifications/ntf_1/read"),
        ("POST", "/notifications/read-all"),
        ("GET", "/notifications/preferences"),
        ("PUT", "/notifications/preferences"),
    ]:
        assert api.call(method, path, {} if method in ("POST", "PUT") else None).status == 401

    # Invalid query parameter & invalid phone number rejected with 422
    assert api.get("/notifications", "vol0", query={"unread_only": "maybe"}).status == 422
    assert api.put("/notifications/preferences", {"phone": "not-a-phone!"}, "vol0").status == 422
    assert api.put("/notifications/preferences", {"phone": "+91 98765-43210"}, "vol0").status == 200

    # PII fields and tokens stripped from metadata
    res = notifications.emit(
        api.deps.ctx,
        event_type=E.NEW_DONATION.value,
        entity_type="donation",
        entity_id="don_sec",
        recipients=["vol0"],
        data={
            "category": "blankets",
            "quantity": 3,
            "email": "secret-other@example.org",
            "phone": "+919999999999",
            "contact_phone": "+918888888888",
            "token": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
        },
        dedupe_key="sec-meta-1",
    )
    assert "secret-other@example.org" not in str(res[0])
    assert "+919999999999" not in str(res[0])
    assert "+918888888888" not in str(res[0])
    assert "eyJhbGci" not in str(res[0])
