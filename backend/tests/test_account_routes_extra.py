from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app
from app.core.auth import get_verified_user
from app.db.mongodb import get_database
from tests.test_account_routes import FakeDB, PROFILE_PAYLOAD, as_user


def test_bootstrap_rejects_closed_account():
    db = FakeDB()
    db.accounts.docs.append({"_id": "a1", "firebase_uid": "uid-a", "status": "closed"})
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    try:
        with TestClient(app) as client:
            res = client.post("/api/account/bootstrap", headers={"Idempotency-Key": "r1"}, json={"profile": PROFILE_PAYLOAD})
        assert res.status_code == 403
        assert res.json()["detail"]["code"] == "ACCOUNT_CLOSED"
        # must not create/reactivate
        assert db.accounts.docs[0]["status"] == "closed"
        assert len(db.business_profiles.docs) == 0
    finally:
        app.dependency_overrides.clear()


def test_get_profile_rejects_closed_account():
    db = FakeDB()
    db.accounts.docs.append({"_id": "a1", "firebase_uid": "uid-a", "status": "closed"})
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    try:
        with TestClient(app) as client:
            res = client.get("/api/business-profile")
        assert res.status_code == 403
        assert res.json()["detail"]["code"] == "ACCOUNT_CLOSED"
    finally:
        app.dependency_overrides.clear()


def test_get_profile_rejects_nonexistent_account():
    db = FakeDB()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    try:
        with TestClient(app) as client:
            res = client.get("/api/business-profile")
        assert res.status_code == 403
        assert res.json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"
    finally:
        app.dependency_overrides.clear()


def test_bootstrap_same_key_different_payload_conflicts():
    db = FakeDB()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    try:
        with TestClient(app) as client:
            h = {"Idempotency-Key": "same"}
            r1 = client.post("/api/account/bootstrap", headers=h, json={"profile": PROFILE_PAYLOAD})
            changed = {**PROFILE_PAYLOAD, "business_name": "Other"}
            r2 = client.post("/api/account/bootstrap", headers=h, json={"profile": changed})
        assert r1.status_code == 200
        assert r2.status_code == 409
        assert r2.json()["detail"]["code"] == "IDEMPOTENCY_KEY_CONFLICT"
    finally:
        app.dependency_overrides.clear()
