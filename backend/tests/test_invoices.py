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
        self.business_profiles = FakeCollection()
        self.clients = FakeCollection()
        self.quotations = FakeCollection()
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
    assert r.json() == {"deleted": True, "id": inv["id"]}
    assert fake_db.invoices.find_one({"_id": ObjectId(inv["id"])}) is None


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


def test_invoice_cancel_safeguards_preserve_record_and_scope(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    draft = client.post(
        "/api/invoices",
        headers={"Idempotency-Key": "cancel-draft-create"},
        json={"invoice": INVOICE_PAYLOAD},
    ).json()
    assert draft["status"] == "draft"

    # Draft invoices cannot be cancelled, and the rejected attempt is not audited.
    draft_cancel = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "cancel-draft"},
        json={"expected_version": 1},
    )
    assert draft_cancel.status_code == 409
    assert draft_cancel.json()["detail"]["code"] == "IMMUTABLE_INVOICE"
    draft_record = fake_db.invoices.find_one({"_id": ObjectId(draft["id"])})
    assert draft_record["status"] == "draft"
    assert draft_record["version"] == 1
    assert fake_db.invoice_audit_logs.docs == []

    finalized = client.post(
        f"/api/invoices/{draft['id']}/finalize",
        headers={"Idempotency-Key": "cancel-finalize"},
        json={"expected_version": 1, "registration_status": "regular"},
    )
    assert finalized.status_code == 200
    finalized_invoice = finalized.json()
    assert finalized_invoice["status"] == "finalized"
    assert finalized_invoice["version"] == 2
    original_number = finalized_invoice["invoice_number"]
    original_finalized_at = finalized_invoice["finalized_at"]

    # Seed unrelated client/quotation records to prove cancellation is not cascading.
    client_record = {"_id": ObjectId(), "account_uid": "u1", "name": "Preserved Client", "status": "active"}
    quotation_record = {"_id": ObjectId(), "account_uid": "u1", "quotation_number": "QTN-2026-0001", "status": "finalized"}
    fake_db.clients.docs.append(deepcopy(client_record))
    fake_db.quotations.docs.append(deepcopy(quotation_record))
    before_record = deepcopy(fake_db.invoices.find_one({"_id": ObjectId(draft["id"])}))

    # Stale version is rejected without mutation.
    stale = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "cancel-stale"},
        json={"expected_version": 1},
    )
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "VERSION_CONFLICT"
    assert fake_db.invoices.find_one({"_id": ObjectId(draft["id"])}) == before_record

    # Another account cannot cancel or inspect audit history and causes no mutation.
    app.dependency_overrides[get_verified_user] = as_user("u2")
    other_user = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "cancel-other"},
        json={"expected_version": 2},
    )
    assert other_user.status_code == 404
    assert other_user.json()["detail"]["code"] == "NOT_FOUND"
    assert client.get(f"/api/invoices/{draft['id']}/audit").status_code == 404
    assert fake_db.invoices.find_one({"_id": ObjectId(draft["id"])}) == before_record

    # Owner cancels; the invoice record is updated in place and not deleted.
    app.dependency_overrides[get_verified_user] = as_user("u1")
    cancelled = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "cancel-owner"},
        json={"expected_version": 2},
    )
    assert cancelled.status_code == 200
    cancelled_invoice = cancelled.json()
    assert cancelled_invoice["id"] == draft["id"]
    assert cancelled_invoice["status"] == "cancelled"
    assert cancelled_invoice["version"] == 3
    assert cancelled_invoice["invoice_number"] == original_number
    assert cancelled_invoice["financial_year"] == finalized_invoice["financial_year"]
    assert cancelled_invoice["finalized_at"] == original_finalized_at
    assert cancelled_invoice["cancelled_at"] is not None
    assert cancelled_invoice["document_type"] == finalized_invoice["document_type"]
    assert cancelled_invoice["supplier_snapshot"] == finalized_invoice["supplier_snapshot"]
    assert cancelled_invoice["client_snapshot"] == finalized_invoice["client_snapshot"]
    assert cancelled_invoice["place_of_supply"] == finalized_invoice["place_of_supply"]
    assert cancelled_invoice["is_inter_state"] == finalized_invoice["is_inter_state"]
    assert cancelled_invoice["items"] == finalized_invoice["items"]
    assert cancelled_invoice["tax_summary"] == finalized_invoice["tax_summary"]
    assert cancelled_invoice["notes"] == finalized_invoice["notes"]
    assert cancelled_invoice["terms"] == finalized_invoice["terms"]
    assert cancelled_invoice["source_quotation_id"] == finalized_invoice["source_quotation_id"]

    stored = fake_db.invoices.find_one({"_id": ObjectId(draft["id"])})
    assert stored is not None
    assert stored["invoice_number"] == original_number
    assert stored["status"] == "cancelled"
    assert fake_db.clients.docs == [client_record]
    assert fake_db.quotations.docs == [quotation_record]
    assert len(fake_db.invoices.docs) == 1

    # Idempotent replay returns the same cancelled response and does not add audit rows.
    replay = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "cancel-owner"},
        json={"expected_version": 2},
    )
    assert replay.status_code == 200
    assert replay.json() == cancelled_invoice
    assert len(fake_db.invoices.docs) == 1
    audit = client.get(f"/api/invoices/{draft['id']}/audit")
    assert audit.status_code == 200
    assert [entry["action"] for entry in audit.json()["items"]] == ["finalized", "cancelled"]
    cancelled_audit = audit.json()["items"][1]
    assert cancelled_audit["previous_status"] == "finalized"
    assert cancelled_audit["new_status"] == "cancelled"
    assert cancelled_audit["invoice_number"] == original_number
    assert cancelled_audit["previous_version"] == 2
    assert cancelled_audit["new_version"] == 3

    # A new key cannot cancel an already cancelled invoice.
    duplicate = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "cancel-duplicate"},
        json={"expected_version": 3},
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "ALREADY_CANCELLED"
    assert fake_db.invoices.find_one({"_id": ObjectId(draft["id"])})["status"] == "cancelled"
    assert len(fake_db.invoice_audit_logs.docs) == 2
    assert client.get(f"/api/invoices/{draft['id']}").json() == cancelled_invoice


def test_invoice_cancel_requires_auth_and_missing_id_is_safe(client, fake_db):
    unauthorized = client.post(
        "/api/invoices/507f1f77bcf86cd799439011/cancel",
        headers={"Idempotency-Key": "cancel-unauth"},
        json={"expected_version": 1},
    )
    assert unauthorized.status_code == 401
    assert fake_db.invoice_mutations.docs == []
    assert fake_db.invoice_audit_logs.docs == []

    app.dependency_overrides[get_verified_user] = as_user("u1")
    missing = client.post(
        "/api/invoices/507f1f77bcf86cd799439011/cancel",
        headers={"Idempotency-Key": "cancel-missing"},
        json={"expected_version": 1},
    )
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "NOT_FOUND"
    invalid_id = client.post(
        "/api/invoices/not-an-object-id/cancel",
        headers={"Idempotency-Key": "cancel-invalid"},
        json={"expected_version": 1},
    )
    assert invalid_id.status_code == 404
    assert invalid_id.json()["detail"]["code"] == "NOT_FOUND"
    assert fake_db.invoices.docs == []
    assert fake_db.invoice_audit_logs.docs == []


def test_cancelled_invoice_can_be_deleted_and_stays_deleted(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    draft = client.post(
        "/api/invoices",
        headers={"Idempotency-Key": "del-cancel-create"},
        json={"invoice": INVOICE_PAYLOAD},
    ).json()
    finalized = client.post(
        f"/api/invoices/{draft['id']}/finalize",
        headers={"Idempotency-Key": "del-cancel-finalize"},
        json={"expected_version": 1},
    ).json()
    cancelled = client.post(
        f"/api/invoices/{draft['id']}/cancel",
        headers={"Idempotency-Key": "del-cancel-cancel"},
        json={"expected_version": 2},
    ).json()
    assert cancelled["status"] == "cancelled"

    # Preserve unrelated records.
    fake_db.clients.docs.append({"_id": ObjectId(), "account_uid": "u1", "name": "Keep"})
    fake_db.quotations.docs.append({"_id": ObjectId(), "account_uid": "u1", "quotation_number": "QTN-1"})

    # Wrong user cannot delete.
    app.dependency_overrides[get_verified_user] = as_user("u2")
    forbidden = client.delete(
        f"/api/invoices/{draft['id']}?expected_version=3",
        headers={"Idempotency-Key": "del-cancel-u2"},
    )
    assert forbidden.status_code == 404
    assert fake_db.invoices.find_one({"_id": ObjectId(draft["id"])}) is not None

    # Owner can delete cancelled invoice.
    app.dependency_overrides[get_verified_user] = as_user("u1")
    deleted = client.delete(
        f"/api/invoices/{draft['id']}?expected_version=3",
        headers={"Idempotency-Key": "del-cancel-owner"},
    )
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True, "id": draft["id"]}
    assert fake_db.invoices.find_one({"_id": ObjectId(draft["id"])}) is None
    assert len(fake_db.clients.docs) == 1
    assert len(fake_db.quotations.docs) == 1

    # Deleted invoice stays deleted (subsequent fetch/delete return not found).
    assert client.get(f"/api/invoices/{draft['id']}").status_code == 404
    missing = client.delete(
        f"/api/invoices/{draft['id']}?expected_version=3",
        headers={"Idempotency-Key": "del-cancel-again"},
    )
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "NOT_FOUND"

    # Idempotent replay of original delete key returns the same response.
    replay = client.delete(
        f"/api/invoices/{draft['id']}?expected_version=3",
        headers={"Idempotency-Key": "del-cancel-owner"},
    )
    assert replay.status_code == 200
    assert replay.json() == {"deleted": True, "id": draft["id"]}


def test_finalized_invoice_cannot_be_deleted_but_cancelled_can(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    draft = client.post(
        "/api/invoices",
        headers={"Idempotency-Key": "del-final-create"},
        json={"invoice": INVOICE_PAYLOAD},
    ).json()
    finalized = client.post(
        f"/api/invoices/{draft['id']}/finalize",
        headers={"Idempotency-Key": "del-final-finalize"},
        json={"expected_version": 1},
    ).json()
    assert finalized["status"] == "finalized"

    # Active/finalized invoice cannot be deleted.
    blocked = client.delete(
        f"/api/invoices/{draft['id']}?expected_version=2",
        headers={"Idempotency-Key": "del-final-blocked"},
    )
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "IMMUTABLE_INVOICE"
    assert fake_db.invoices.find_one({"_id": ObjectId(draft["id"])}) is not None


@pytest.mark.parametrize(
    "registration_status,expected",
    [("regular", 200), ("composition", 422), ("unregistered", 422)],
)
def test_finalize_enforces_registration_rules(client, fake_db, registration_status, expected):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    fake_db.business_profiles.docs.append(
        {"_id": "p1", "account_uid": "u1", "registration_status": registration_status}
    )
    draft = client.post(
        "/api/invoices",
        headers={"Idempotency-Key": "rules-create"},
        json={"invoice": INVOICE_PAYLOAD},
    ).json()
    result = client.post(
        f"/api/invoices/{draft['id']}/finalize",
        headers={"Idempotency-Key": "rules-finalize"},
        json={"expected_version": 1},
    )
    assert result.status_code == expected
    if expected == 422:
        assert fake_db.invoice_sequences.docs == []


def test_deleting_a_cancelled_invoice_leaves_an_audit_record(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user("u1")
    draft = client.post(
        "/api/invoices",
        headers={"Idempotency-Key": "trace-create"},
        json={"invoice": INVOICE_PAYLOAD},
    ).json()
    base = f"/api/invoices/{draft['id']}"
    finalized = client.post(
        f"{base}/finalize", headers={"Idempotency-Key": "trace-finalize"}, json={"expected_version": 1}
    ).json()
    client.post(f"{base}/cancel", headers={"Idempotency-Key": "trace-cancel"}, json={"expected_version": 2})
    deleted = client.delete(f"{base}?expected_version=3", headers={"Idempotency-Key": "trace-delete"})
    assert deleted.status_code == 200
    entry = fake_db.invoice_audit_logs.docs[-1]
    assert entry["action"] == "deleted"
    assert entry["invoice_number"] == finalized["invoice_number"]
    assert entry["record"]["status"] == "cancelled"
