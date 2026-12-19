from sqlalchemy import func, select

from app.db.models import User, UserRole
from app.db import session as db_session
from app.security.passwords import verify_password


REGISTER = {
    "full_name": "Ada Volunteer",
    "email": "ada@example.com",
    "phone": "5550100111",
    "password": "WinterSnow1!",
    "confirm_password": "WinterSnow1!",
    "role": "volunteer",
    "accepted_terms": True,
}


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_database_starts_empty(client):
    assert db_session.SessionLocal is not None
    db = db_session.SessionLocal()
    try:
        count = db.scalar(select(func.count()).select_from(User)) or 0
        assert count == 0
    finally:
        db.close()


def test_register_login_me_and_persistence(client):
    created = client.post("/api/v1/auth/register", json=REGISTER)
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["email"] == "ada@example.com"
    assert body["role"] == "volunteer"
    assert body["onboarding_complete"] is False
    assert "password" not in body

    db = db_session.SessionLocal()
    try:
        user = db.scalar(select(User).where(User.email == "ada@example.com"))
        assert user is not None
        assert user.password_hash != REGISTER["password"]
        assert verify_password(REGISTER["password"], user.password_hash)
        assert user.role == UserRole.volunteer
    finally:
        db.close()

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "ada@example.com", "password": "WinterSnow1!"},
    )
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role"] == "volunteer"


def test_duplicate_email_rejected(client):
    assert client.post("/api/v1/auth/register", json=REGISTER).status_code == 201
    again = client.post("/api/v1/auth/register", json=REGISTER)
    assert again.status_code == 409


def test_cannot_register_platform_admin(client):
    payload = {**REGISTER, "email": "admin@example.com", "role": "platform_admin"}
    response = client.post("/api/v1/auth/register", json=payload)
    assert response.status_code in {400, 422}


def test_me_requires_auth(client):
    assert client.get("/api/v1/auth/me").status_code == 401


def test_wrong_password(client):
    client.post("/api/v1/auth/register", json=REGISTER)
    response = client.post(
        "/api/v1/auth/login",
        json={"email": "ada@example.com", "password": "not-the-password"},
    )
    assert response.status_code == 401


def test_logout_and_role_isolation(client):
    volunteer = client.post("/api/v1/auth/register", json=REGISTER).json()
    assert volunteer["role"] == "volunteer"
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "ada@example.com", "password": "WinterSnow1!"},
    ).json()
    headers = {"Authorization": f"Bearer {login['access_token']}"}
    assert client.get("/api/v1/volunteer/ping", headers=headers).status_code == 200
    assert client.get("/api/v1/ngo/ping", headers=headers).status_code == 403
    assert client.get("/api/v1/centre/ping", headers=headers).status_code == 403
    assert client.get("/api/v1/shelter/ping", headers=headers).status_code == 403

    out = client.post("/api/v1/auth/logout", headers=headers, json={"refresh_token": login["refresh_token"]})
    assert out.status_code == 200


def test_empty_analytics_are_zero(client):
    client.post(
        "/api/v1/auth/register",
        json={**REGISTER, "email": "centre@example.com", "role": "centre_manager", "full_name": "Centre Lead"},
    )
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "centre@example.com", "password": "WinterSnow1!"},
    ).json()
    headers = {"Authorization": f"Bearer {login['access_token']}"}
    stats = client.get("/api/v1/analytics/overview", headers=headers).json()
    assert stats["total_donations"] == 0
    assert stats["open_requests"] == 0
    assert stats["active_deliveries"] == 0
    notes = client.get("/api/v1/notifications", headers=headers).json()
    assert notes == []


def test_onboarding_volunteer_profile(client):
    client.post("/api/v1/auth/register", json=REGISTER)
    token = client.post(
        "/api/v1/auth/login",
        json={"email": "ada@example.com", "password": "WinterSnow1!"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    updated = client.put(
        "/api/v1/profiles/me",
        headers=headers,
        json={
            "location": "Toronto",
            "availability": "Weekends",
            "preferred_delivery_area": "Downtown",
            "transport": "Car",
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["onboarding_complete"] is True
    me = client.get("/api/v1/auth/me", headers=headers).json()
    assert me["onboarding_complete"] is True
