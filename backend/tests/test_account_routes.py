from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app.main import app
from app.core.auth import get_verified_user
from app.db.mongodb import get_database


class FakeInsertResult:
    def __init__(self, inserted_id):
        self.inserted_id = inserted_id


class FakeCollection:
    def __init__(self, name, db):
        self.name = name
        self.db = db
        self.docs = []
        self._id = 1

    def create_index(self, *args, **kwargs):
        return None

    def find_one(self, query, sort=None, projection=None, session=None):
        for doc in self.docs:
            if self._matches(doc, query):
                return deepcopy(doc)
        return None

    def insert_one(self, doc, session=None):
        if self.name == "business_profiles":
            for existing in self.docs:
                if existing.get("account_uid") == doc.get("account_uid"):
                    raise DuplicateKeyError("duplicate account_uid")
        if self.name == "accounts":
            for existing in self.docs:
                if existing.get("firebase_uid") == doc.get("firebase_uid"):
                    raise DuplicateKeyError("duplicate firebase_uid")
        if self.name in ("bootstrap_requests", "profile_update_requests"):
            for existing in self.docs:
                if (
                    existing.get("firebase_uid") == doc.get("firebase_uid")
                    and existing.get("request_id") == doc.get("request_id")
                ):
                    raise DuplicateKeyError("duplicate request")
        new_doc = deepcopy(doc)
        if "_id" not in new_doc:
            new_doc["_id"] = f"{self.name}-{self._id}"
            self._id += 1
        self.docs.append(new_doc)
        return FakeInsertResult(new_doc["_id"])

    def update_one(self, query, update, upsert=False, session=None):
        for doc in self.docs:
            if self._matches(doc, query):
                self._apply_update(doc, update)
                return type("R", (), {"matched_count": 1, "modified_count": 1})
        if upsert:
            new_doc = {}
            # apply setOnInsert first
            for k, v in update.get("$setOnInsert", {}).items():
                new_doc[k] = v
            for k, v in update.get("$set", {}).items():
                new_doc[k] = v
            # also include query fields if simple equality
            for k, v in query.items():
                if not isinstance(v, dict):
                    new_doc.setdefault(k, v)
            self.insert_one(new_doc)
            return type("R", (), {"matched_count": 0, "modified_count": 0})
        return type("R", (), {"matched_count": 0, "modified_count": 0})

    def find_one_and_update(self, query, update, upsert=False, return_document=None, session=None):
        for doc in self.docs:
            if self._matches(doc, query):
                self._apply_update(doc, update)
                return deepcopy(doc)
        if upsert:
            new_doc = {}
            for k, v in update.get("$setOnInsert", {}).items():
                new_doc[k] = v
            for k, v in update.get("$set", {}).items():
                new_doc[k] = v
            for k, v in query.items():
                if not isinstance(v, dict):
                    new_doc.setdefault(k, v)
            for k, v in update.get("$inc", {}).items():
                new_doc[k] = new_doc.get(k, 0) + v
            self.insert_one(new_doc)
            return deepcopy(new_doc)
        return None

    def _apply_update(self, doc, update):
        for k, v in update.get("$set", {}).items():
            doc[k] = v
        for k, v in update.get("$inc", {}).items():
            doc[k] = doc.get(k, 0) + v
        # $setOnInsert is ignored on existing docs

    def _matches(self, doc, query):
        for k, v in query.items():
            if doc.get(k) != v:
                return False
        return True


class FakeSession:
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def with_transaction(self, fn): return fn(self)

class FakeClient:
    def start_session(self): return FakeSession()

class FakeDB:
    def __init__(self):
        self.client = FakeClient()
        self.accounts = FakeCollection("accounts", self)
        self.business_profiles = FakeCollection("business_profiles", self)
        self.bootstrap_requests = FakeCollection("bootstrap_requests", self)
        self.profile_update_requests = FakeCollection("profile_update_requests", self)
        self.account_delete_requests = FakeCollection("account_delete_requests", self)
        self.rate_limit_buckets = FakeCollection("rate_limit_buckets", self)


@pytest.fixture
def fake_db():
    db = FakeDB()
    db.accounts.docs.append({"_id": "a1", "firebase_uid": "uid-a", "status": "active"})
    db.accounts.docs.append({"_id": "a2", "firebase_uid": "uid-b", "status": "active"})
    return db


@pytest.fixture
def client(fake_db):
    app.dependency_overrides[get_database] = lambda: fake_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def as_user(uid: str, email="user@example.com"):
    def override():
        return {"uid": uid, "email": email}

    return override


PROFILE_PAYLOAD = {
    "owner_name": "Owner Name",
    "business_name": "Example Business",
    "registration_status": "unregistered",
    "gstin": None,
    "address": "Example address",
    "state_code": "27",
}


def test_get_profile_requires_auth(client):
    app.dependency_overrides.pop(get_verified_user, None)
    response = client.get("/api/business-profile")
    assert response.status_code == 401


def test_bootstrap_creates_profile_for_verified_uid(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("uid-a")

    response = client.post(
        "/api/account/bootstrap",
        headers={"Idempotency-Key": "req-1"},
        json={"profile": PROFILE_PAYLOAD},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "active"
    assert data["existing"] is False
    assert fake_db.business_profiles.docs[0]["account_uid"] == "uid-a"


def test_bootstrap_rejects_missing_idempotency_key(client):
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    response = client.post("/api/account/bootstrap", json={"profile": PROFILE_PAYLOAD})
    assert response.status_code == 400


def test_bootstrap_is_idempotent_for_same_request(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    headers = {"Idempotency-Key": "req-1"}

    first = client.post("/api/account/bootstrap", headers=headers, json={"profile": PROFILE_PAYLOAD})
    second = client.post("/api/account/bootstrap", headers=headers, json={"profile": PROFILE_PAYLOAD})

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["business_profile_id"] == second.json()["business_profile_id"]
    assert len(fake_db.business_profiles.docs) == 1


def test_bootstrap_does_not_overwrite_existing_profile_on_retry(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("uid-a")

    first = client.post(
        "/api/account/bootstrap",
        headers={"Idempotency-Key": "req-1"},
        json={"profile": PROFILE_PAYLOAD},
    )
    assert first.status_code == 200

    changed = {**PROFILE_PAYLOAD, "business_name": "Changed Name"}
    second = client.post(
        "/api/account/bootstrap",
        headers={"Idempotency-Key": "req-2"},
        json={"profile": changed},
    )

    assert second.status_code == 200
    assert second.json()["existing"] is True
    assert len(fake_db.business_profiles.docs) == 1
    assert fake_db.business_profiles.docs[0]["business_name"] == "Example Business"


def test_bootstrap_handles_concurrent_insert_race_same_payload(client, fake_db, monkeypatch):
    app.dependency_overrides[get_verified_user] = as_user("uid-a")

    original_insert_one = fake_db.business_profiles.insert_one
    inserted = {"done": False}

    def race_insert(doc, session=None):
        # Simulate another request winning the race with the SAME payload and committing
        # both profile + bootstrap request record (transactional outcome).
        if not inserted["done"]:
            inserted["done"] = True
            winning_profile = {
                "_id": "winner-profile",
                "account_uid": "uid-a",
                "owner_name": PROFILE_PAYLOAD["owner_name"],
                "business_name": PROFILE_PAYLOAD["business_name"],
                "registration_status": PROFILE_PAYLOAD["registration_status"],
                "gstin": PROFILE_PAYLOAD["gstin"],
                "address": PROFILE_PAYLOAD["address"],
                "state_code": PROFILE_PAYLOAD["state_code"],
                "version": 1,
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            }
            fake_db.business_profiles.docs.append(winning_profile)
            # winning request used same key+same fingerprint and stored exact response
            from app.core.idempotency import mutation_fingerprint
            fp = mutation_fingerprint(operation="bootstrap", payload=PROFILE_PAYLOAD)
            fake_db.bootstrap_requests.docs.append({
                "_id": "req-1",
                "firebase_uid": "uid-a",
                "request_id": "race-1",
                "operation": "bootstrap",
                "fingerprint": fp,
                "account_id": "a1",
                "business_profile_id": "winner-profile",
                "response": {
                    "business_account_id": "a1",
                    "business_profile_id": "winner-profile",
                    "status": "active",
                    "existing": False,
                },
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            })
        raise DuplicateKeyError("duplicate account_uid")

    monkeypatch.setattr(fake_db.business_profiles, "insert_one", race_insert)
    response = client.post("/api/account/bootstrap", headers={"Idempotency-Key": "race-1"}, json={"profile": PROFILE_PAYLOAD})
    assert response.status_code == 200
    body = response.json()
    assert body["business_profile_id"] == "winner-profile"
    assert body["existing"] is False  # exact original response replayed
    assert len(fake_db.business_profiles.docs) == 1


def test_bootstrap_handles_concurrent_insert_race_different_payload(client, fake_db, monkeypatch):
    app.dependency_overrides[get_verified_user] = as_user("uid-a")

    def race_insert(doc, session=None):
        # Simulate another request winning with a DIFFERENT payload but same idempotency key.
        if not any(d.get("account_uid") == "uid-a" for d in fake_db.business_profiles.docs):
            fake_db.business_profiles.docs.append({
                "_id": "winner-profile",
                "account_uid": "uid-a",
                "owner_name": "Winner",
                "business_name": "Winner Biz",
                "registration_status": "unregistered",
                "gstin": None,
                "address": "Addr",
                "state_code": "27",
                "version": 1,
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            })
            from app.core.idempotency import mutation_fingerprint
            fp = mutation_fingerprint(operation="bootstrap", payload={**PROFILE_PAYLOAD, "business_name": "Winner Biz", "owner_name": "Winner", "address": "Addr"})
            fake_db.bootstrap_requests.docs.append({
                "_id": "req-1",
                "firebase_uid": "uid-a",
                "request_id": "race-2",
                "operation": "bootstrap",
                "fingerprint": fp,
                "account_id": "a1",
                "business_profile_id": "winner-profile",
                "response": {
                    "business_account_id": "a1",
                    "business_profile_id": "winner-profile",
                    "status": "active",
                    "existing": False,
                },
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            })
        raise DuplicateKeyError("duplicate account_uid")

    monkeypatch.setattr(fake_db.business_profiles, "insert_one", race_insert)
    response = client.post("/api/account/bootstrap", headers={"Idempotency-Key": "race-2"}, json={"profile": PROFILE_PAYLOAD})
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "IDEMPOTENCY_KEY_CONFLICT"
    assert len(fake_db.business_profiles.docs) == 1
    assert fake_db.business_profiles.docs[0]["business_name"] == "Winner Biz"




def test_get_profile_returns_only_own_profile(client, fake_db):
    fake_db.accounts.docs.append({"_id": "a1", "firebase_uid": "uid-a", "status": "active"})
    fake_db.accounts.docs.append({"_id": "a2", "firebase_uid": "uid-b", "status": "active"})
    fake_db.business_profiles.docs.append({
        "_id": "p1", "account_uid": "uid-a", "owner_name": "A", "business_name": "Biz A",
        "registration_status": "unregistered", "gstin": None, "address": "A", "state_code": "27", "version": 1,
    })
    fake_db.business_profiles.docs.append({
        "_id": "p2", "account_uid": "uid-b", "owner_name": "B", "business_name": "Biz B",
        "registration_status": "unregistered", "gstin": None, "address": "B", "state_code": "29", "version": 1,
    })

    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    response = client.get("/api/business-profile")
    assert response.status_code == 200
    assert response.json()["id"] == "p1"
    assert response.json()["owner_name"] == "A"


def test_update_profile_rejects_stale_version(client, fake_db):
    fake_db.business_profiles.docs.append({
        "_id": "p1", "account_uid": "uid-a", "owner_name": "A", "business_name": "Biz A",
        "registration_status": "unregistered", "gstin": None, "address": "A", "state_code": "27", "version": 2,
    })
    app.dependency_overrides[get_verified_user] = as_user("uid-a")

    response = client.put(
        "/api/business-profile",
        headers={"Idempotency-Key": "upd-1"},
        json={"expected_version": 1, "profile": PROFILE_PAYLOAD},
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "VERSION_CONFLICT"


def test_update_profile_is_idempotent_after_lost_response(client, fake_db):
    fake_db.business_profiles.docs.append({
        "_id": "p1", "account_uid": "uid-a", "owner_name": "A", "business_name": "Biz A",
        "registration_status": "unregistered", "gstin": None, "address": "A", "state_code": "27", "version": 1,
    })
    app.dependency_overrides[get_verified_user] = as_user("uid-a")
    headers = {"Idempotency-Key": "upd-1"}
    body = {"expected_version": 1, "profile": PROFILE_PAYLOAD}

    first = client.put("/api/business-profile", headers=headers, json=body)
    assert first.status_code == 200
    assert first.json()["version"] == 2

    # Simulate lost response / retry with same request + same expected version.
    second = client.put("/api/business-profile", headers=headers, json=body)
    assert second.status_code == 200
    assert second.json() == first.json()
    assert fake_db.business_profiles.docs[0]["version"] == 2


def test_update_profile_does_not_accept_uid_from_body(client, fake_db):
    fake_db.business_profiles.docs.append({
        "_id": "p1", "account_uid": "uid-a", "owner_name": "A", "business_name": "Biz A",
        "registration_status": "unregistered", "gstin": None, "address": "A", "state_code": "27", "version": 1,
    })
    fake_db.business_profiles.docs.append({
        "_id": "p2", "account_uid": "uid-b", "owner_name": "B", "business_name": "Biz B",
        "registration_status": "unregistered", "gstin": None, "address": "B", "state_code": "29", "version": 1,
    })
    app.dependency_overrides[get_verified_user] = as_user("uid-a")

    # Extra uid fields should be rejected by schema (extra=forbid) or ignored; either way must not affect uid-b.
    response = client.put(
        "/api/business-profile",
        headers={"Idempotency-Key": "upd-1"},
        json={"expected_version": 1, "profile": PROFILE_PAYLOAD, "uid": "uid-b", "account_uid": "uid-b"},
    )
    # Pydantic extra=forbid means this should fail validation, which is safe.
    assert response.status_code == 422
    assert fake_db.business_profiles.docs[1]["owner_name"] == "B"
