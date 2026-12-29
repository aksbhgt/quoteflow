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


def test_client_delete_preserves_historical_documents_and_unlinks_reference(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD})
    cid = r.json()["id"]

    quote_snapshot = {
        "name": "Acme Co",
        "business_name": "Acme",
        "phone": "9876543210",
        "email": "a@b.com",
        "billing_address": "Mumbai",
        "gstin": "27AABCU9603R1ZM",
    }
    invoice_snapshot = {
        "name": "Acme Co",
        "businessName": "Acme",
        "phone": "9876543210",
        "email": "a@b.com",
        "billingAddress": "Mumbai",
        "gstin": "27AABCU9603R1ZM",
    }
    fake_db.quotations.docs.append({
        "_id": "q1",
        "account_uid": "u1",
        "client_id": cid,
        "client_snapshot": deepcopy(quote_snapshot),
        "grand_total": 118,
    })
    fake_db.quotations.docs.append({
        "_id": "q2",
        "account_uid": "u1",
        "client_id": cid,
        "client_snapshot": deepcopy(quote_snapshot),
        "grand_total": 236,
    })
    fake_db.invoices.docs.append({
        "_id": "inv1",
        "account_uid": "u1",
        "client_id": cid,
        "client_snapshot": deepcopy(invoice_snapshot),
        "status": "finalized",
        "tax_summary": {"grandTotal": 118},
    })
    # A different account's document must never be touched.
    fake_db.quotations.docs.append({
        "_id": "q-other",
        "account_uid": "u2",
        "client_id": cid,
        "client_snapshot": {"name": "Other"},
    })

    r = client.delete(f"/api/clients/{cid}?expected_version=1", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 200
    assert r.json() == {"deleted": True, "id": cid}
    assert fake_db.clients.find_one({"_id": ObjectId(cid)}) is None

    preserved_quotes = [d for d in fake_db.quotations.docs if d["_id"] in {"q1", "q2"}]
    assert len(preserved_quotes) == 2
    for quote in preserved_quotes:
        assert quote["client_snapshot"] == quote_snapshot
        assert quote["client_id"] is None
        assert quote["grand_total"] in {118, 236}

    preserved_invoice = next(d for d in fake_db.invoices.docs if d["_id"] == "inv1")
    assert preserved_invoice["client_snapshot"] == invoice_snapshot
    assert preserved_invoice["client_id"] is None
    assert preserved_invoice["status"] == "finalized"
    assert preserved_invoice["tax_summary"] == {"grandTotal": 118}

    other_doc = next(d for d in fake_db.quotations.docs if d["_id"] == "q-other")
    assert other_doc["client_id"] == cid


def test_client_delete_requires_authentication(client, fake_db):
    r = client.delete("/api/clients/507f1f77bcf86cd799439011?expected_version=1", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 401
    assert r.json()["detail"]["code"] == "UNAUTHENTICATED"
    assert fake_db.client_mutations.docs == []


def test_client_delete_rejects_other_users_client(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    created = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD}).json()

    app.dependency_overrides[get_verified_user] = as_user("u2")
    r = client.delete(f"/api/clients/{created['id']}?expected_version=1", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "NOT_FOUND"
    assert fake_db.clients.find_one({"account_uid": "u1", "name": "Acme Co"}) is not None


def test_client_delete_not_found(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.delete("/api/clients/507f1f77bcf86cd799439011?expected_version=1", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "NOT_FOUND"

    r = client.delete("/api/clients/not-an-object-id?expected_version=1", headers={"Idempotency-Key":"d2"})
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "NOT_FOUND"


def test_client_delete_stale_version_keeps_client(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    created = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD}).json()
    r = client.delete(f"/api/clients/{created['id']}?expected_version=2", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "VERSION_CONFLICT"
    assert fake_db.clients.find_one({"account_uid": "u1", "name": "Acme Co"}) is not None


def test_client_delete_backend_failure_does_not_delete(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    created = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD}).json()
    # Simulate a backend/database failure that prevents opening the transaction.
    fake_db.client = object()
    r = client.delete(f"/api/clients/{created['id']}?expected_version=1", headers={"Idempotency-Key":"d1"})
    assert r.status_code == 503
    assert r.json()["detail"]["code"] == "TRANSACTIONS_UNSUPPORTED"
    assert fake_db.clients.find_one({"account_uid": "u1", "name": "Acme Co"}) is not None
    assert not any(m.get("operation") == "delete" for m in fake_db.client_mutations.docs)


def test_client_delete_idempotent_replay_and_second_key_not_silent_success(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    created = client.post("/api/clients", headers={"Idempotency-Key":"c1"}, json={"client": CLIENT_PAYLOAD}).json()
    headers = {"Idempotency-Key":"d1"}
    r1 = client.delete(f"/api/clients/{created['id']}?expected_version=1", headers=headers)
    r2 = client.delete(f"/api/clients/{created['id']}?expected_version=1", headers=headers)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.json() == r2.json() == {"deleted": True, "id": created["id"]}
    assert fake_db.clients.find_one({"account_uid": "u1", "name": "Acme Co"}) is None
    assert len([m for m in fake_db.client_mutations.docs if m.get("operation") == "delete"]) == 1

    r3 = client.delete(f"/api/clients/{created['id']}?expected_version=1", headers={"Idempotency-Key":"d2"})
    assert r3.status_code == 404
    assert r3.json()["detail"]["code"] == "NOT_FOUND"



def test_deleted_client_excluded_from_list_and_historical_quotation_preserved(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    active = client.post(
        "/api/clients",
        headers={"Idempotency-Key": "c-active"},
        json={"client": {**CLIENT_PAYLOAD, "name": "Active Client"}},
    ).json()
    doomed = client.post(
        "/api/clients",
        headers={"Idempotency-Key": "c-doomed"},
        json={"client": {**CLIENT_PAYLOAD, "name": "Doomed Client"}},
    ).json()

    snapshot = {
        "name": "Doomed Client",
        "business_name": "Acme",
        "phone": "9876543210",
        "email": "a@b.com",
        "billing_address": "Mumbai",
        "gstin": "27AABCU9603R1ZM",
    }
    quote = client.post(
        "/api/quotations",
        headers={"Idempotency-Key": "q-doomed"},
        json={
            "quotation": {
                "client_id": doomed["id"],
                "client_snapshot": snapshot,
                "items": [{"description": "Service", "quantity": 1, "unit_rate": 100, "discount_percent": 0}],
                "notes": None,
                "discount_percent": 0,
            }
        },
    )
    assert quote.status_code == 200
    quote_id = quote.json()["id"]

    deleted = client.delete(
        f"/api/clients/{doomed['id']}?expected_version=1",
        headers={"Idempotency-Key": "d-doomed"},
    )
    assert deleted.status_code == 200

    listed = client.get("/api/clients")
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["items"]] == [active["id"]]

    # Refreshing/reopening reads from the server again and still excludes the deleted client.
    refreshed = client.get("/api/clients")
    assert refreshed.status_code == 200
    assert [item["id"] for item in refreshed.json()["items"]] == [active["id"]]
    assert all(item["id"] != doomed["id"] for item in refreshed.json()["items"])

    preserved = client.get(f"/api/quotations/{quote_id}")
    assert preserved.status_code == 200
    assert preserved.json()["client_id"] is None
    assert preserved.json()["client_snapshot"] == snapshot
