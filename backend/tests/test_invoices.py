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

class FakeClient:
    def start_session(self): return FakeSession()

class FakeDB:
    def __init__(self):
        self.client = FakeClient()
        self.accounts = FakeCollection()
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

INVOICE_PAYLOAD = {
    "document_type": "tax_invoice",
    "client_id": None,
    "client_snapshot": {"name": "Client", "businessName": None, "phone": "9999999999", "email": None, "billingAddress": None, "gstin": None},
    "supplier_snapshot": {"supplierType": "gst_registered", "businessName": "Biz", "gstin": "27AABCU9603R1ZM", "pan": "AABCU9603R", "stateCode": "27", "stateName": "Maharashtra", "billingAddress": "Addr", "email": None, "phone": None, "logoUri": None},
    "place_of_supply": "27",
    "is_inter_state": False,
    "items": [{"description": "Svc", "hsn_sac": "9983", "quantity": 1, "unit_rate": 100, "discount_percent": 0, "supply_treatment": "taxable", "gst_rate_percent": 18}],
    "notes": None,
    "terms": None,
    "source_quotation_id": None,
    "tax_summary": {"grandTotal": 118},
    "computed_items": [{"description": "Svc", "lineTotal": 118}],
}


def test_invoice_draft_crud_and_ownership(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.post("/api/invoices", headers={"Idempotency-Key": "i1"}, json={"invoice": INVOICE_PAYLOAD})
    assert r.status_code == 200
    inv = r.json()
    assert inv["status"] == "draft"
    assert inv["invoice_number"] is None
    assert inv["version"] == 1

    r = client.get("/api/invoices")
    assert len(r.json()["items"]) == 1

    r = client.put(f"/api/invoices/{inv['id']}", headers={"Idempotency-Key": "i2"}, json={"expected_version": 1, "invoice": {**INVOICE_PAYLOAD, "notes": "n"}})
    assert r.status_code == 200
    assert r.json()["version"] == 2

    # ownership
    app.dependency_overrides[get_verified_user] = as_user("u2")
    assert client.get(f"/api/invoices/{inv['id']}").status_code == 404

    app.dependency_overrides[get_verified_user] = as_user("u1")
    r = client.delete(f"/api/invoices/{inv['id']}?expected_version=2", headers={"Idempotency-Key": "i3"})
    assert r.status_code == 200


def test_invoice_draft_idempotency_and_conflict(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    h = {"Idempotency-Key": "same"}
    r1 = client.post("/api/invoices", headers=h, json={"invoice": INVOICE_PAYLOAD})
    r2 = client.post("/api/invoices", headers=h, json={"invoice": INVOICE_PAYLOAD})
    assert r1.json()["id"] == r2.json()["id"]
    assert len(fake_db.invoices.docs) == 1

    r = client.put(f"/api/invoices/{r1.json()['id']}", headers={"Idempotency-Key": "u2"}, json={"expected_version": 99, "invoice": INVOICE_PAYLOAD})
    assert r.status_code == 409
