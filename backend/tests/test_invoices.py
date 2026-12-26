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
        self.invoice_sequences = FakeCollection()
        self.invoice_audit_logs = FakeCollection()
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


def test_invoice_finalization_sequential_numbering_immutability_and_audit(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    d1 = client.post("/api/invoices", headers={"Idempotency-Key": "c1"}, json={"invoice": INVOICE_PAYLOAD}).json()
    d2 = client.post("/api/invoices", headers={"Idempotency-Key": "c2"}, json={"invoice": INVOICE_PAYLOAD}).json()

    # Finalize first draft
    f1 = client.post(
        f"/api/invoices/{d1['id']}/finalize",
        headers={"Idempotency-Key": "fin-1"},
        json={"expected_version": 1, "registration_status": "regular"},
    )
    assert f1.status_code == 200
    inv1 = f1.json()
    assert inv1["status"] == "finalized"
    assert inv1["invoice_number"].startswith("INV-")
    assert inv1["invoice_number"].endswith("-0001")
    assert inv1["financial_year"] is not None
    assert inv1["finalized_at"] is not None
    assert inv1["version"] == 2

    # Idempotent retry replays exact response without advancing sequence
    f1_retry = client.post(
        f"/api/invoices/{d1['id']}/finalize",
        headers={"Idempotency-Key": "fin-1"},
        json={"expected_version": 1, "registration_status": "regular"},
    )
    assert f1_retry.status_code == 200
    assert f1_retry.json() == inv1

    # Duplicate/concurrent finalization attempt with new key is rejected
    f1_dup = client.post(
        f"/api/invoices/{d1['id']}/finalize",
        headers={"Idempotency-Key": "fin-1-dup"},
        json={"expected_version": 1},
    )
    assert f1_dup.status_code == 409
    assert f1_dup.json()["detail"]["code"] == "IMMUTABLE_INVOICE"

    # Finalize second draft -> sequential -0002
    f2 = client.post(
        f"/api/invoices/{d2['id']}/finalize",
        headers={"Idempotency-Key": "fin-2"},
        json={"expected_version": 1},
    )
    assert f2.status_code == 200
    assert f2.json()["invoice_number"].endswith("-0002")

    # Finalized invoice cannot be edited or deleted
    edit_res = client.put(
        f"/api/invoices/{d1['id']}",
        headers={"Idempotency-Key": "edit-final"},
        json={"expected_version": 2, "invoice": {**INVOICE_PAYLOAD, "notes": "tamper"}},
    )
    assert edit_res.status_code == 409
    del_res = client.delete(f"/api/invoices/{d1['id']}?expected_version=2", headers={"Idempotency-Key": "del-final"})
    assert del_res.status_code == 409

    # Cancel finalized invoice retains number
    cancel_res = client.post(
        f"/api/invoices/{d1['id']}/cancel",
        headers={"Idempotency-Key": "can-1"},
        json={"expected_version": 2},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"
    assert cancel_res.json()["invoice_number"] == inv1["invoice_number"]
    assert cancel_res.json()["cancelled_at"] is not None

    # Audit trail records both finalized and cancelled events
    audit_res = client.get(f"/api/invoices/{d1['id']}/audit")
    assert audit_res.status_code == 200
    actions = [item["action"] for item in audit_res.json()["items"]]
    assert actions == ["finalized", "cancelled"]


def test_invoice_finalization_tenant_isolation_and_per_tenant_sequence(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    u1_draft = client.post("/api/invoices", headers={"Idempotency-Key": "u1-c"}, json={"invoice": INVOICE_PAYLOAD}).json()

    # u2 cannot finalize or view audit of u1's invoice
    app.dependency_overrides[get_verified_user] = as_user("u2")
    assert client.post(
        f"/api/invoices/{u1_draft['id']}/finalize",
        headers={"Idempotency-Key": "u2-fin-u1"},
        json={"expected_version": 1},
    ).status_code == 404
    assert client.get(f"/api/invoices/{u1_draft['id']}/audit").status_code == 404

    # u2 has independent sequence starting at 0001
    u2_draft = client.post("/api/invoices", headers={"Idempotency-Key": "u2-c"}, json={"invoice": INVOICE_PAYLOAD}).json()
    u2_fin = client.post(
        f"/api/invoices/{u2_draft['id']}/finalize",
        headers={"Idempotency-Key": "u2-fin"},
        json={"expected_version": 1},
    )
    assert u2_fin.status_code == 200
    assert u2_fin.json()["invoice_number"].endswith("-0001")
