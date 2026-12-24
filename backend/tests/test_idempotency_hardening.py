from __future__ import annotations

from copy import deepcopy

from bson import ObjectId
from fastapi.testclient import TestClient

from app.core.auth import get_verified_user
from app.db.mongodb import get_database
from app.main import app
from tests.fakes import FakeDB


def as_user(uid):
    def override():
        return {"uid": uid, "email": f"{uid}@example.com"}
    return override


def setup_db():
    db = FakeDB()
    db.accounts.docs.append({"_id": ObjectId(), "firebase_uid": "u1", "status": "active"})
    return db


CLIENT = {"name":"Acme","phone":"9999999999","business_name":None,"email":None,"gstin":None,"billing_address":None}
QUOTE = {"client_id":None,"client_snapshot":{"name":"Acme","business_name":None,"phone":"9999999999","email":None,"billing_address":None,"gstin":None},"items":[{"description":"Svc","quantity":1,"unit_rate":100,"discount_percent":0}],"notes":None,"discount_percent":0}
INVOICE = {
    "document_type":"tax_invoice","client_id":None,
    "client_snapshot":{"name":"Acme","businessName":None,"phone":"9999999999","email":None,"billingAddress":None,"gstin":None},
    "supplier_snapshot":{"name":"Owner","businessName":"Biz","gstin":"27AABCU9603R1ZM","address":"Mumbai","stateCode":"27"},
    "place_of_supply":"27","is_inter_state":False,
    "items":[{"description":"Svc","hsn_sac":None,"quantity":1,"unit_rate":100,"discount_percent":0,"supply_treatment":"taxable","gst_rate_percent":18}],
    "notes":None,"terms":None,"source_quotation_id":None,
    "tax_summary":{"grandTotal":118},"computed_items":[{"description":"Svc","lineTotal":118}]
}
PROFILE = {
    "owner_name":"Owner","business_name":"Biz","registration_status":"unregistered",
    "gstin":None,"address":"Mumbai","state_code":"27"
}


def test_client_create_replay_returns_original_response_after_resource_changes():
    db = setup_db()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "create-1"}
            r1 = c.post("/api/clients", headers=h, json={"client": CLIENT})
            assert r1.status_code == 200
            original = r1.json()
            # mutate resource after original create
            for doc in db.clients.docs:
                if str(doc["_id"]) == original["id"]:
                    doc["name"] = "MUTATED"
                    doc["version"] = 99
            r2 = c.post("/api/clients", headers=h, json={"client": CLIENT})
            assert r2.status_code == 200
            assert r2.json() == original
            assert r2.json()["name"] == "Acme"
    finally:
        app.dependency_overrides.clear()


def test_missing_resource_referenced_by_create_record_does_not_recreate():
    db = setup_db()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "create-1"}
            r1 = c.post("/api/clients", headers=h, json={"client": CLIENT})
            original = r1.json()
            # delete the resource but keep mutation record
            db.clients.docs.clear()
            r2 = c.post("/api/clients", headers=h, json={"client": CLIENT})
            assert r2.status_code == 200
            assert r2.json() == original
            # must NOT recreate
            assert len(db.clients.docs) == 0
    finally:
        app.dependency_overrides.clear()


def test_quotation_status_noop_is_recorded_and_replayed():
    db = setup_db()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            q = c.post("/api/quotations", headers={"Idempotency-Key":"q1"}, json={"quotation": QUOTE}).json()
            h = {"Idempotency-Key": "status-noop"}
            r1 = c.patch(f"/api/quotations/{q['id']}/status", headers=h, json={"expected_version":1,"status":"draft"})
            r2 = c.patch(f"/api/quotations/{q['id']}/status", headers=h, json={"expected_version":1,"status":"draft"})
            assert r1.status_code == 200
            assert r2.status_code == 200
            assert r1.json() == r2.json()
            # mutation record exists
            assert any(m.get("request_id")=="status-noop" and m.get("operation")=="status" for m in db.quotation_mutations.docs)
    finally:
        app.dependency_overrides.clear()


def test_bootstrap_replay_after_profile_changes_returns_original_response():
    db = setup_db()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "boot-1"}
            r1 = c.post("/api/account/bootstrap", headers=h, json={"profile": PROFILE})
            assert r1.status_code == 200
            original = r1.json()
            # change profile after bootstrap
            for doc in db.business_profiles.docs:
                doc["business_name"] = "CHANGED"
                doc["version"] = 99
            r2 = c.post("/api/account/bootstrap", headers=h, json={"profile": PROFILE})
            assert r2.status_code == 200
            assert r2.json() == original
    finally:
        app.dependency_overrides.clear()


def test_profile_update_replay_returns_original_response_after_subsequent_change():
    db = setup_db()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            boot = c.post("/api/account/bootstrap", headers={"Idempotency-Key":"b1"}, json={"profile": PROFILE}).json()
            assert boot["status"] == "active"
            h = {"Idempotency-Key": "upd-1"}
            r1 = c.put("/api/business-profile", headers=h, json={"expected_version":1,"profile":{**PROFILE,"business_name":"New"}})
            assert r1.status_code == 200
            original = r1.json()
            # subsequent real change
            c.put("/api/business-profile", headers={"Idempotency-Key":"upd-2"}, json={"expected_version":2,"profile":{**PROFILE,"business_name":"Later"}})
            # replay original request
            r2 = c.put("/api/business-profile", headers=h, json={"expected_version":1,"profile":{**PROFILE,"business_name":"New"}})
            assert r2.status_code == 200
            assert r2.json() == original
            assert r2.json()["business_name"] == "New"
    finally:
        app.dependency_overrides.clear()


def test_create_same_key_different_payload_conflict_invoice():
    db = setup_db()
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "same"}
            r1 = c.post("/api/invoices", headers=h, json={"invoice": INVOICE})
            r2 = c.post("/api/invoices", headers=h, json={"invoice": {**INVOICE, "notes": "different"}})
            assert r1.status_code == 200
            assert r2.status_code == 409
            assert r2.json()["detail"]["code"] == "IDEMPOTENCY_KEY_CONFLICT"
    finally:
        app.dependency_overrides.clear()
