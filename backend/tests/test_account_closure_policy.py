from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone

from bson import ObjectId
from fastapi.testclient import TestClient

from app.core.auth import get_verified_user
from app.db.mongodb import get_database
from app.main import app
from tests.fakes import FakeDB


def as_user(uid: str):
    def override():
        return {"uid": uid, "email": f"{uid}@example.com"}

    return override


PROFILE = {
    "owner_name": "Owner",
    "business_name": "Biz",
    "registration_status": "unregistered",
    "gstin": None,
    "address": "Mumbai",
    "state_code": "27",
}
CLIENT = {
    "name": "Acme",
    "phone": "9999999999",
    "business_name": None,
    "email": None,
    "gstin": None,
    "billing_address": None,
}
QUOTE = {
    "client_id": None,
    "client_snapshot": {
        "name": "Acme",
        "business_name": None,
        "phone": "9999999999",
        "email": None,
        "billing_address": None,
        "gstin": None,
    },
    "items": [{"description": "Svc", "quantity": 1, "unit_rate": 100, "discount_percent": 0}],
    "notes": None,
    "discount_percent": 0,
}
INVOICE = {
    "document_type": "tax_invoice",
    "client_id": None,
    "client_snapshot": {
        "name": "Acme",
        "businessName": None,
        "phone": "9999999999",
        "email": None,
        "billingAddress": None,
        "gstin": None,
    },
    "supplier_snapshot": {
        "name": "Owner",
        "businessName": "Biz",
        "gstin": "27AABCU9603R1ZM",
        "address": "Mumbai",
        "stateCode": "27",
    },
    "place_of_supply": "27",
    "is_inter_state": False,
    "items": [
        {
            "description": "Svc",
            "hsn_sac": None,
            "quantity": 1,
            "unit_rate": 100,
            "discount_percent": 0,
            "supply_treatment": "taxable",
            "gst_rate_percent": 18,
        }
    ],
    "notes": None,
    "terms": None,
    "source_quotation_id": None,
    "tax_summary": {"grandTotal": 118},
    "computed_items": [{"description": "Svc", "lineTotal": 118}],
}


def _seed_active_account(db: FakeDB, uid: str = "u1") -> None:
    db.accounts.docs.append({"_id": ObjectId(), "firebase_uid": uid, "status": "active"})


def _close_account(db: FakeDB, uid: str = "u1") -> dict:
    for doc in db.accounts.docs:
        if doc.get("firebase_uid") == uid:
            doc["status"] = "closed"
            doc["closed_at"] = datetime(2026, 12, 27, tzinfo=timezone.utc)
            return doc
    raise AssertionError("account not found")


def _snapshot_records(db: FakeDB) -> dict:
    return {
        "accounts": deepcopy(db.accounts.docs),
        "business_profiles": deepcopy(db.business_profiles.docs),
        "clients": deepcopy(db.clients.docs),
        "quotations": deepcopy(db.quotations.docs),
        "invoices": deepcopy(db.invoices.docs),
        "client_mutations": deepcopy(db.client_mutations.docs),
        "quotation_mutations": deepcopy(db.quotation_mutations.docs),
        "invoice_mutations": deepcopy(db.invoice_mutations.docs),
        "bootstrap_requests": deepcopy(db.bootstrap_requests.docs),
        "profile_update_requests": deepcopy(db.profile_update_requests.docs),
    }


def test_closed_account_cannot_access_protected_endpoints():
    db = FakeDB()
    _seed_active_account(db, "u1")
    _close_account(db, "u1")
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            assert c.get("/api/business-profile").status_code == 403
            assert c.get("/api/clients").status_code == 403
            assert c.post("/api/clients", headers={"Idempotency-Key": "c1"}, json={"client": CLIENT}).status_code == 403
            assert c.get("/api/quotations").status_code == 403
            assert c.post("/api/quotations", headers={"Idempotency-Key": "q1"}, json={"quotation": QUOTE}).status_code == 403
            assert c.get("/api/invoices").status_code == 403
            assert c.post("/api/invoices", headers={"Idempotency-Key": "i1"}, json={"invoice": INVOICE}).status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_closed_account_cannot_bootstrap_or_reactivate_itself():
    db = FakeDB()
    _seed_active_account(db, "u1")
    _close_account(db, "u1")
    before = deepcopy(db.accounts.docs)
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post(
                "/api/account/bootstrap",
                headers={"Idempotency-Key": "boot-closed"},
                json={"profile": PROFILE},
            )
        assert res.status_code == 403
        assert res.json()["detail"]["code"] == "ACCOUNT_CLOSED"
        # Account row remains closed; no new account/profile/bootstrap record created.
        assert db.accounts.docs == before
        assert db.business_profiles.docs == []
        assert db.bootstrap_requests.docs == []
    finally:
        app.dependency_overrides.clear()


def test_closed_account_status_does_not_mutate_or_delete_existing_records():
    db = FakeDB()
    _seed_active_account(db, "u1")
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            boot = c.post("/api/account/bootstrap", headers={"Idempotency-Key": "b1"}, json={"profile": PROFILE})
            assert boot.status_code == 200
            created_client = c.post("/api/clients", headers={"Idempotency-Key": "c1"}, json={"client": CLIENT})
            assert created_client.status_code == 200
            created_quote = c.post("/api/quotations", headers={"Idempotency-Key": "q1"}, json={"quotation": QUOTE})
            assert created_quote.status_code == 200
            created_invoice = c.post("/api/invoices", headers={"Idempotency-Key": "i1"}, json={"invoice": INVOICE})
            assert created_invoice.status_code == 200

            before_close = _snapshot_records(db)
            _close_account(db, "u1")

            # Protected access is denied after closure...
            denied = c.get("/api/clients")
            assert denied.status_code == 403
            assert denied.json()["detail"]["code"] == "ACCOUNT_CLOSED"

            # ...but existing business/profile/financial records remain unchanged.
            after_denied = _snapshot_records(db)
            # Account status change is the only intended difference.
            assert after_denied["business_profiles"] == before_close["business_profiles"]
            assert after_denied["clients"] == before_close["clients"]
            assert after_denied["quotations"] == before_close["quotations"]
            assert after_denied["invoices"] == before_close["invoices"]
            assert after_denied["client_mutations"] == before_close["client_mutations"]
            assert after_denied["quotation_mutations"] == before_close["quotation_mutations"]
            assert after_denied["invoice_mutations"] == before_close["invoice_mutations"]
            assert after_denied["bootstrap_requests"] == before_close["bootstrap_requests"]
            assert after_denied["profile_update_requests"] == before_close["profile_update_requests"]

            # No records were silently deleted.
            assert len(after_denied["business_profiles"]) == 1
            assert len(after_denied["clients"]) == 1
            assert len(after_denied["quotations"]) == 1
            assert len(after_denied["invoices"]) == 1
            # Account remains closed (no reactivation).
            assert after_denied["accounts"][0]["status"] == "closed"
    finally:
        app.dependency_overrides.clear()
