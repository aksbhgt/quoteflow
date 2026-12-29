from __future__ import annotations

from copy import deepcopy

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient

from app.core.auth import get_verified_user
from app.db.mongodb import get_database
from app.main import app


class FakeInsertResult:
    def __init__(self, inserted_id):
        self.inserted_id = inserted_id


class FakeCursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, key, direction):
        reverse = direction == -1
        self.docs.sort(key=lambda d: d.get(key), reverse=reverse)
        return self

    def __iter__(self):
        return iter(self.docs)


class FakeCollection:
    def __init__(self):
        self.docs = []

    def create_index(self, *args, **kwargs):
        return None

    def _match(self, doc, query):
        for k, v in query.items():
            if k == "$or":
                if not any(self._match(doc, cond) for cond in v):
                    return False
                continue
            if isinstance(v, dict) and "$regex" in v:
                import re
                val = (doc.get(k) or "")
                if not re.search(v["$regex"], val, re.I):
                    return False
                continue
            if doc.get(k) != v:
                return False
        return True

    def find_one(self, query, projection=None, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                return deepcopy(doc)
        return None

    def find(self, query, session=None):
        return FakeCursor([deepcopy(d) for d in self.docs if self._match(d, query)])

    def insert_one(self, doc, session=None):
        new = deepcopy(doc)
        if "_id" not in new:
            new["_id"] = ObjectId()
        self.docs.append(new)
        return FakeInsertResult(new["_id"])

    def update_one(self, query, update, upsert=False, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                for k, v in update.get("$set", {}).items():
                    doc[k] = v
                for k, v in update.get("$inc", {}).items():
                    doc[k] = doc.get(k, 0) + v
                return type("R", (), {"matched_count": 1, "modified_count": 1})
        if upsert:
            new = {}
            for k, v in update.get("$setOnInsert", {}).items():
                new[k] = v
            for k, v in query.items():
                if not isinstance(v, dict):
                    new.setdefault(k, v)
            for k, v in update.get("$set", {}).items():
                new[k] = v
            for k, v in update.get("$inc", {}).items():
                new[k] = new.get(k, 0) + v
            self.insert_one(new)
            return type("R", (), {"matched_count": 0, "modified_count": 0})
        return type("R", (), {"matched_count": 0, "modified_count": 0})

    def find_one_and_update(self, query, update, upsert=False, return_document=None, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                for k, v in update.get("$set", {}).items():
                    doc[k] = v
                for k, v in update.get("$inc", {}).items():
                    doc[k] = doc.get(k, 0) + v
                return deepcopy(doc)
        if upsert:
            new = {}
            for k, v in update.get("$setOnInsert", {}).items():
                new[k] = v
            for k, v in query.items():
                if not isinstance(v, dict):
                    new.setdefault(k, v)
            for k, v in update.get("$set", {}).items():
                new[k] = v
            for k, v in update.get("$inc", {}).items():
                new[k] = new.get(k, 0) + v
            self.insert_one(new, session=session)
            return deepcopy(new)
        return None

    def delete_one(self, query, session=None):
        for i, doc in enumerate(self.docs):
            if self._match(doc, query):
                self.docs.pop(i)
                return type("R", (), {"deleted_count": 1})
        return type("R", (), {"deleted_count": 0})


class FakeSession:
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def with_transaction(self, fn): return fn(self)
    def start_transaction(self): return None
    def commit_transaction(self): return None
    def abort_transaction(self): return None
    def end_session(self): return None

class FakeClient:
    def start_session(self): return FakeSession()

class FakeDB:
    def __init__(self):
        self.client = FakeClient()
        self.accounts = FakeCollection()
        self.clients = FakeCollection()
        self.client_mutations = FakeCollection()
        self.quotations = FakeCollection()
        self.quotation_mutations = FakeCollection()
        self.quotation_sequences = FakeCollection()
        self.invoices = FakeCollection()
        self.invoice_mutations = FakeCollection()
        self.rate_limit_buckets = FakeCollection()


@pytest.fixture
def fake_db():
    db = FakeDB()
    db.accounts.docs.append({'_id': 'acc-u1', 'firebase_uid': 'u1', 'status': 'active'})
    db.accounts.docs.append({'_id': 'acc-u2', 'firebase_uid': 'u2', 'status': 'active'})
    return db


@pytest.fixture
def client(fake_db):
    app.dependency_overrides[get_database] = lambda: fake_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def as_user(uid):
    def override():
        return {"uid": uid, "email": f"{uid}@example.com"}

    return override


QUOTE_PAYLOAD = {
    "client_id": None,
    "client_snapshot": {"name": "Acme", "business_name": None, "phone": "9999999999", "email": None, "billing_address": None, "gstin": None},
    "items": [{"description": "Service", "quantity": 2, "unit_rate": 100, "discount_percent": 0}],
    "notes": "n",
    "discount_percent": 0,
}


def test_quotation_crud_status_and_ownership(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.post("/api/quotations", headers={"Idempotency-Key": "q1"}, json={"quotation": QUOTE_PAYLOAD})
    assert r.status_code == 200
    q = r.json()
    assert q["quotation_number"].startswith("QTN-")
    assert q["status"] == "draft"
    assert q["grand_total"] == 200.0
    assert q["version"] == 1

    # list/get
    assert client.get("/api/quotations").json()["items"][0]["id"] == q["id"]
    assert client.get(f"/api/quotations/{q['id']}").status_code == 200

    # update draft
    upd = {**QUOTE_PAYLOAD, "notes": "updated"}
    r = client.put(f"/api/quotations/{q['id']}", headers={"Idempotency-Key": "q2"}, json={"expected_version": 1, "quotation": upd})
    assert r.status_code == 200
    assert r.json()["notes"] == "updated"
    assert r.json()["version"] == 2

    # status transition
    r = client.patch(f"/api/quotations/{q['id']}/status", headers={"Idempotency-Key": "q3"}, json={"expected_version": 2, "status": "sent"})
    assert r.status_code == 200
    assert r.json()["status"] == "sent"
    assert r.json()["version"] == 3

    # invalid transition
    r = client.patch(f"/api/quotations/{q['id']}/status", headers={"Idempotency-Key": "q4"}, json={"expected_version": 3, "status": "draft"})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "INVALID_STATUS_TRANSITION"

    # cannot edit non-draft
    r = client.put(f"/api/quotations/{q['id']}", headers={"Idempotency-Key": "q5"}, json={"expected_version": 3, "quotation": upd})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "IMMUTABLE_QUOTATION"

    # ownership
    app.dependency_overrides[get_verified_user] = as_user("u2")
    assert client.get(f"/api/quotations/{q['id']}").status_code == 404


def test_quotation_idempotent_create_and_version_conflict(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    h = {"Idempotency-Key": "same"}
    r1 = client.post("/api/quotations", headers=h, json={"quotation": QUOTE_PAYLOAD})
    r2 = client.post("/api/quotations", headers=h, json={"quotation": QUOTE_PAYLOAD})
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    assert len(fake_db.quotations.docs) == 1

    r = client.patch(f"/api/quotations/{r1.json()['id']}/status", headers={"Idempotency-Key": "s2"}, json={"expected_version": 99, "status": "sent"})
    assert r.status_code == 409


def test_quotation_delete_draft_only(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    q = client.post("/api/quotations", headers={"Idempotency-Key": "q1"}, json={"quotation": QUOTE_PAYLOAD}).json()
    r = client.delete(f"/api/quotations/{q['id']}?expected_version=1", headers={"Idempotency-Key": "d1"})
    assert r.status_code == 200
    assert r.json()["deleted"] is True

def test_quotation_finalize_uses_supported_sent_status(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    q = client.post("/api/quotations", headers={"Idempotency-Key": "q-finalize-sent"}, json={"quotation": QUOTE_PAYLOAD}).json()
    assert q["status"] == "draft"

    sent = client.patch(
        f"/api/quotations/{q['id']}/status",
        headers={"Idempotency-Key": "q-finalize-sent-1"},
        json={"expected_version": 1, "status": "sent"},
    )
    assert sent.status_code == 200
    body = sent.json()
    assert body["status"] == "sent"
    assert body["version"] == 2

    # Persists after reload.
    fetched = client.get(f"/api/quotations/{q['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["status"] == "sent"

    # Issued/sent quotations are immutable.
    edit = client.put(
        f"/api/quotations/{q['id']}",
        headers={"Idempotency-Key": "q-finalize-sent-edit"},
        json={"expected_version": 2, "quotation": {**QUOTE_PAYLOAD, "notes": "changed"}},
    )
    assert edit.status_code == 409

    # Invalid/unsupported statuses are rejected.
    bad = client.patch(
        f"/api/quotations/{q['id']}/status",
        headers={"Idempotency-Key": "q-finalize-bad"},
        json={"expected_version": 2, "status": "finalized"},
    )
    assert bad.status_code == 422
