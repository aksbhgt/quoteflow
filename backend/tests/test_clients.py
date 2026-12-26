from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone

from bson import ObjectId

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.auth import get_verified_user
from app.db.mongodb import get_database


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
        self._id = 1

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
                val = doc.get(k) or ""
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
            self._id += 1
        self.docs.append(new)
        return FakeInsertResult(new["_id"])

    def update_one(self, query, update, upsert=False, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                for k,v in update.get("$set",{}).items(): doc[k]=v
                for k,v in update.get("$inc",{}).items(): doc[k]=doc.get(k,0)+v
                return type("R", (), {"matched_count":1,"modified_count":1})
        if upsert:
            new = {}
            for k,v in update.get("$setOnInsert",{}).items(): new[k]=v
            for k,v in query.items():
                if not isinstance(v, dict): new.setdefault(k,v)
            for k,v in update.get("$set",{}).items(): new[k]=v
            for k,v in update.get("$inc",{}).items(): new[k]=new.get(k,0)+v
            self.insert_one(new)
            return type("R", (), {"matched_count":0,"modified_count":0})
        return type("R", (), {"matched_count":0,"modified_count":0})

    def find_one_and_update(self, query, update, upsert=False, return_document=None, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                for k,v in update.get("$set",{}).items(): doc[k]=v
                for k,v in update.get("$inc",{}).items(): doc[k]=doc.get(k,0)+v
                return deepcopy(doc)
        if upsert:
            new = {}
            for k,v in update.get("$setOnInsert",{}).items(): new[k]=v
            for k,v in query.items():
                if not isinstance(v, dict): new.setdefault(k,v)
            for k,v in update.get("$set",{}).items(): new[k]=v
            for k,v in update.get("$inc",{}).items(): new[k]=new.get(k,0)+v
            self.insert_one(new, session=session)
            return deepcopy(new)
        return None

    def delete_one(self, query, session=None):
        for i,doc in enumerate(self.docs):
            if self._match(doc, query):
                self.docs.pop(i)
                return type("R", (), {"deleted_count":1})
        return type("R", (), {"deleted_count":0})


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
        self.clients = FakeCollection()
        self.client_mutations = FakeCollection()
        self.quotations = FakeCollection()
        self.quotation_mutations = FakeCollection()
        self.quotation_sequences = FakeCollection()
        self.invoices = FakeCollection()
        self.invoice_mutations = FakeCollection()
        self.accounts = FakeCollection()
        self.business_profiles = FakeCollection()
        self.bootstrap_requests = FakeCollection()
        self.profile_update_requests = FakeCollection()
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

CLIENT_PAYLOAD = {
    "name": "Acme Co",
    "phone": "9876543210",
    "business_name": "Acme",
    "email": "a@b.com",
    "gstin": "27AABCU9603R1ZM",
    "billing_address": "Mumbai",
}


def test_client_crud_and_ownership(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    # create
    r = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD})
    assert r.status_code == 200
    created = r.json()
    assert created["name"] == "Acme Co"
    assert created["version"] == 1

    # list
    r = client.get("/api/clients")
    assert r.status_code == 200
    assert len(r.json()["items"]) == 1

    # get
    r = client.get(f"/api/clients/{created['id']}")
    assert r.status_code == 200

    # update
    updated_payload = {**CLIENT_PAYLOAD, "name": "Acme Updated"}
    r = client.put(f"/api/clients/{created['id']}", headers={"Idempotency-Key":"u1"}, json={"expected_version":1, "client": updated_payload})
    assert r.status_code == 200
    assert r.json()["name"] == "Acme Updated"
    assert r.json()["version"] == 2

    # ownership isolation
    app.dependency_overrides[get_verified_user] = as_user("u2")
    r = client.get(f"/api/clients/{created['id']}")
    assert r.status_code == 404

    # delete by owner
    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.delete(f"/api/clients/{created['id']}?expected_version=2", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 200
    assert r.json()["deleted"] is True


def test_client_version_conflict_and_idempotent_create(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    h = {"Idempotency-Key":"same"}
    r1 = client.post("/api/clients", headers=h, json={"client": CLIENT_PAYLOAD})
    r2 = client.post("/api/clients", headers=h, json={"client": CLIENT_PAYLOAD})
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    assert len(fake_db.clients.docs) == 1

    # stale update
    r = client.put(f"/api/clients/{r1.json()['id']}", headers={"Idempotency-Key":"u2"}, json={"expected_version":99, "client": CLIENT_PAYLOAD})
    assert r.status_code == 409


def test_client_delete_blocked_when_referenced(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD})
    cid = r.json()["id"]
    # fake quotation reference
    fake_db.quotations.docs.append({"_id":"q1","account_uid":"u1","client_id":cid})
    r = client.delete(f"/api/clients/{cid}?expected_version=1", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "CLIENT_REFERENCED"
