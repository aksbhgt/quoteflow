from __future__ import annotations

from copy import deepcopy

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app.core.auth import get_verified_user, get_verified_user_for_account_deletion
from app.db.mongodb import get_database
from app.main import app
from tests.fakes import FakeDB, FakeSession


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
CLIENT = {"name": "Acme", "phone": "9999999999", "business_name": None, "email": None, "gstin": None, "billing_address": None}
QUOTE = {"client_id": None, "client_snapshot": {"name": "Acme", "business_name": None, "phone": "9999999999", "email": None, "billing_address": None, "gstin": None}, "items": [{"description": "Svc", "quantity": 1, "unit_rate": 100, "discount_percent": 0}], "notes": None, "discount_percent": 0}
INVOICE = {"document_type": "tax_invoice", "client_id": None, "client_snapshot": {"name": "Acme", "businessName": None, "phone": "9999999999", "email": None, "billingAddress": None, "gstin": None}, "supplier_snapshot": {"name": "Owner", "businessName": "Biz", "gstin": "27AABCU9603R1ZM", "address": "Mumbai", "stateCode": "27"}, "place_of_supply": "27", "is_inter_state": False, "items": [{"description": "Svc", "hsn_sac": None, "quantity": 1, "unit_rate": 100, "discount_percent": 0, "supply_treatment": "taxable", "gst_rate_percent": 18}], "notes": None, "terms": None, "source_quotation_id": None, "tax_summary": {"grandTotal": 118}, "computed_items": [{"description": "Svc", "lineTotal": 118}]}


def _seed_account_with_records(db: FakeDB, uid: str = "u1") -> None:
    db.accounts.docs.append({"_id": ObjectId(), "firebase_uid": uid, "status": "active"})
    db.business_profiles.docs.append({"_id": ObjectId(), "account_uid": uid, "owner_name": "Owner", "business_name": "Biz", "registration_status": "regular", "gstin": "27ABCDE1234F1Z5", "address": "Secret Address", "state_code": "27", "version": 1})
    db.clients.docs.append({"_id": ObjectId(), "account_uid": uid, "name": "Acme", "version": 1})
    db.quotations.docs.append({"_id": ObjectId(), "account_uid": uid, "quotation_number": "QTN-2026-0001", "status": "draft", "version": 1})
    db.invoices.docs.append({"_id": ObjectId(), "account_uid": uid, "invoice_number": None, "status": "draft", "version": 1})
    db.quotation_sequences.docs.append({"_id": ObjectId(), "account_uid": uid, "year": 2026, "seq": 1})
    db.client_mutations.docs.append({"_id": ObjectId(), "account_uid": uid, "request_id": "c1", "operation": "create", "fingerprint": "fp", "resource_id": "x", "response": {"id": "x"}})
    db.quotation_mutations.docs.append({"_id": ObjectId(), "account_uid": uid, "request_id": "q1", "operation": "create", "fingerprint": "fp", "resource_id": "x", "response": {"id": "x"}})
    db.invoice_mutations.docs.append({"_id": ObjectId(), "account_uid": uid, "request_id": "i1", "operation": "create", "fingerprint": "fp", "resource_id": "x", "response": {"id": "x"}})
    db.bootstrap_requests.docs.append({"_id": ObjectId(), "firebase_uid": uid, "request_id": "b1", "operation": "bootstrap", "fingerprint": "fp", "response": {"status": "active"}})
    db.profile_update_requests.docs.append({"_id": ObjectId(), "firebase_uid": uid, "request_id": "p1", "operation": "update_profile", "fingerprint": "fp", "response": {"id": "p"}})


def test_delete_account_requires_explicit_confirmation():
    db = FakeDB()
    _seed_account_with_records(db)
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "NOPE"})
        assert res.status_code == 422
        assert db.accounts.docs[0]["status"] == "active"
    finally:
        app.dependency_overrides.clear()


def test_delete_account_success_closes_account_disables_firebase_and_preserves_financial_records(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []

    def fake_disable(uid): calls.append(("disable", uid))
    def fake_revoke(uid): calls.append(("revoke", uid))

    monkeypatch.setattr("app.core.firebase.disable_firebase_user", fake_disable)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", fake_revoke)

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
        assert res.status_code == 200
        assert res.json() == {"status": "deleted", "account_closed": True, "firebase_disabled": True, "refresh_tokens_revoked": True}
        assert calls == [("disable", "u1"), ("revoke", "u1")]

        # Account closed
        assert db.accounts.docs[0]["status"] == "closed"
        assert "closed_at" in db.accounts.docs[0]

        # Profile personal data anonymized/removed where appropriate; record retained
        profile = db.business_profiles.docs[0]
        assert profile["owner_name"] == "Deleted Account"
        assert profile["business_name"] == "Deleted Account"
        assert profile["gstin"] is None
        assert profile["address"] == "Deleted"
        assert profile["state_code"] == "00"
        assert profile.get("deleted_at") is not None

        # Financial records preserved (not deleted)
        assert len(db.quotations.docs) == 1
        assert db.quotations.docs[0]["quotation_number"] == "QTN-2026-0001"
        assert len(db.invoices.docs) == 1
        assert len(db.quotation_sequences.docs) == 1
        assert db.quotation_sequences.docs[0]["seq"] == 1

        # Non-financial mutable request records may be removed
        assert db.bootstrap_requests.docs == []
        assert db.profile_update_requests.docs == []
        # Mutation/audit records retained
        assert len(db.client_mutations.docs) == 1
        assert len(db.quotation_mutations.docs) == 1
        assert len(db.invoice_mutations.docs) == 1
    finally:
        app.dependency_overrides.clear()


def test_delete_account_is_idempotent_and_does_not_repeat_firebase_side_effects(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "del-1"}
            body = {"confirm": "DELETE"}
            r1 = c.post("/api/account/delete", headers=h, json=body)
            r2 = c.post("/api/account/delete", headers=h, json=body)
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r1.json() == r2.json()
        assert calls == [("disable", "u1"), ("revoke", "u1")]
        assert db.accounts.docs[0]["status"] == "closed"
        # financial records still preserved
        assert len(db.quotations.docs) == 1
        assert len(db.invoices.docs) == 1
    finally:
        app.dependency_overrides.clear()


def test_delete_account_retries_firebase_revoke_after_partial_failure(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []

    def disable(uid):
        calls.append(("disable", uid))

    state = {"fail_revoke": True}

    def revoke(uid):
        calls.append(("revoke", uid))
        if state["fail_revoke"]:
            raise RuntimeError("boom")

    monkeypatch.setattr("app.core.firebase.disable_firebase_user", disable)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", revoke)

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "del-1"}
            body = {"confirm": "DELETE"}
            r1 = c.post("/api/account/delete", headers=h, json=body)
            assert r1.status_code == 503
            # Mongo side already closed/preserved safely
            assert db.accounts.docs[0]["status"] == "closed"
            assert len(db.quotations.docs) == 1
            assert len(db.invoices.docs) == 1

            state["fail_revoke"] = False
            r2 = c.post("/api/account/delete", headers=h, json=body)
            assert r2.status_code == 200
            assert r2.json()["refresh_tokens_revoked"] is True
        # disable may be called again safely; revoke retried
        assert ("revoke", "u1") in calls
        assert calls.count(("revoke", "u1")) == 2
    finally:
        app.dependency_overrides.clear()


def test_delete_account_fails_safely_when_disable_fails_before_revoke(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []

    def disable(uid):
        calls.append(("disable", uid))
        raise RuntimeError("disable failed")

    monkeypatch.setattr("app.core.firebase.disable_firebase_user", disable)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
        assert res.status_code == 503
        assert db.accounts.docs[0]["status"] == "closed"  # durable closure preserved
        assert ("revoke", "u1") not in calls
    finally:
        app.dependency_overrides.clear()


def test_delete_account_mongodb_failure_does_not_disable_firebase_or_delete_financial_records(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    def boom(*args, **kwargs):
        raise RuntimeError("mongo down")

    monkeypatch.setattr(db.accounts, "update_one", boom)

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app, raise_server_exceptions=False) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
        assert res.status_code >= 500
        # Firebase side effects must not happen when Mongo closure fails.
        assert calls == []
        # Financial records preserved.
        assert len(db.quotations.docs) == 1
        assert len(db.invoices.docs) == 1
        assert len(db.quotation_sequences.docs) == 1
        # account not closed by failed mutation
        assert db.accounts.docs[0]["status"] == "active"
    finally:
        app.dependency_overrides.clear()


def test_closed_account_cannot_access_routes_after_deletion(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: None)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: None)
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
            assert res.status_code == 200
            # protected endpoints now denied
            r = c.get("/api/business-profile")
            assert r.status_code == 403
            assert r.json()["detail"]["code"] == "ACCOUNT_CLOSED"
            # bootstrap/reactivation denied
            b = c.post("/api/account/bootstrap", headers={"Idempotency-Key": "boot-1"}, json={"profile": PROFILE})
            assert b.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_delete_account_without_local_account_still_disables_firebase_and_is_idempotent(monkeypatch):
    db = FakeDB()  # no account row
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "del-1"}
            body = {"confirm": "DELETE"}
            r1 = c.post("/api/account/delete", headers=h, json=body)
            r2 = c.post("/api/account/delete", headers=h, json=body)
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert calls == [("disable", "u1"), ("revoke", "u1")]
    finally:
        app.dependency_overrides.clear()


def test_delete_account_transactions_unsupported_fails_safely(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))
    from pymongo.errors import OperationFailure

    def unsupported_transaction(_self, _callback):
        raise OperationFailure(
            "Transaction numbers are only allowed on a replica set member or mongos",
            code=20,
        )

    monkeypatch.setattr(FakeSession, "with_transaction", unsupported_transaction)

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
        assert res.status_code == 503
        assert res.json()["detail"]["code"] == "TRANSACTIONS_UNSUPPORTED"
        assert calls == []
        assert db.accounts.docs[0]["status"] == "active"
        assert len(db.quotations.docs) == 1
        assert len(db.invoices.docs) == 1
    finally:
        app.dependency_overrides.clear()


def test_delete_account_rejected_when_firebase_token_revoked(monkeypatch):
    from firebase_admin import auth as firebase_auth

    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    def raise_revoked(*args, **kwargs):
        raise firebase_auth.RevokedIdTokenError("revoked")

    monkeypatch.setattr(firebase_auth, "verify_id_token", raise_revoked)
    app.dependency_overrides[get_database] = lambda: db
    try:
        with TestClient(app) as c:
            res = c.post(
                "/api/account/delete",
                headers={"Authorization": "Bearer revoked-token", "Idempotency-Key": "del-1"},
                json={"confirm": "DELETE"},
            )
        assert res.status_code == 401
        assert res.json()["detail"]["code"] == "TOKEN_REVOKED"
        assert calls == []
        assert db.accounts.docs[0]["status"] == "active"
    finally:
        app.dependency_overrides.clear()


def test_delete_account_bookkeeping_failure_still_returns_success(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    def boom(*args, **kwargs):
        raise RuntimeError("bookkeeping failed")

    monkeypatch.setattr(db.account_delete_requests, "update_one", boom)
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
        assert res.status_code == 200
        assert res.json()["refresh_tokens_revoked"] is True
        assert calls == [("disable", "u1"), ("revoke", "u1")]
    finally:
        app.dependency_overrides.clear()


def test_repeat_deletion_with_new_key_keeps_account_closed_and_records_preserved(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            r1 = c.post("/api/account/delete", headers={"Idempotency-Key": "del-1"}, json={"confirm": "DELETE"})
            assert r1.status_code == 200
            first_closed_at = db.accounts.docs[0]["closed_at"]
            r2 = c.post("/api/account/delete", headers={"Idempotency-Key": "del-2"}, json={"confirm": "DELETE"})
        assert r2.status_code == 200
        assert db.accounts.docs[0]["status"] == "closed"
        assert db.accounts.docs[0]["closed_at"] == first_closed_at
        assert len(db.quotations.docs) == 1
        assert len(db.invoices.docs) == 1
        assert len(db.quotation_sequences.docs) == 1
    finally:
        app.dependency_overrides.clear()


def test_delete_account_lost_response_retry_succeeds_with_same_key_after_token_revoked(monkeypatch):
    """A successful response lost after token revocation must replay on retry."""
    from firebase_admin import auth as firebase_auth

    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    state = {"revoked": False}

    def verify(token, check_revoked=False):
        if state["revoked"] and check_revoked:
            raise firebase_auth.RevokedIdTokenError("revoked")
        return {"uid": "u1", "email_verified": True, "email": "u1@example.com"}

    monkeypatch.setattr(firebase_auth, "verify_id_token", verify)
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    try:
        with TestClient(app) as c:
            headers = {"Authorization": "Bearer original-token", "Idempotency-Key": "del-1"}
            body = {"confirm": "DELETE"}
            first = c.post("/api/account/delete", headers=headers, json=body)
            assert first.status_code == 200

            # Response was lost after Firebase revocation; retry with the original token.
            state["revoked"] = True
            retry = c.post("/api/account/delete", headers=headers, json=body)
            assert retry.status_code == 200
            assert retry.json() == first.json()

            # A revoked token still must not authorize a different deletion request.
            other = c.post(
                "/api/account/delete",
                headers={"Authorization": "Bearer original-token", "Idempotency-Key": "del-2"},
                json=body,
            )
            assert other.status_code == 401
            assert other.json()["detail"]["code"] == "TOKEN_REVOKED"

        assert calls == [("disable", "u1"), ("revoke", "u1")]
        assert len(db.account_delete_requests.docs) == 1
        assert db.accounts.docs[0]["status"] == "closed"
        assert len(db.quotations.docs) == 1
        assert len(db.invoices.docs) == 1
    finally:
        app.dependency_overrides.clear()


def test_delete_account_new_request_rejected_with_revoked_token(monkeypatch):
    from firebase_admin import auth as firebase_auth

    db = FakeDB()
    _seed_account_with_records(db)
    calls = []

    def verify(token, check_revoked=False):
        if check_revoked:
            raise firebase_auth.RevokedIdTokenError("revoked")
        return {"uid": "u1", "email_verified": True, "email": "u1@example.com"}

    monkeypatch.setattr(firebase_auth, "verify_id_token", verify)
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    try:
        with TestClient(app) as c:
            res = c.post(
                "/api/account/delete",
                headers={"Authorization": "Bearer revoked-token", "Idempotency-Key": "del-new"},
                json={"confirm": "DELETE"},
            )
        assert res.status_code == 401
        assert res.json()["detail"]["code"] == "TOKEN_REVOKED"
        assert calls == []
        assert db.account_delete_requests.docs == []
        assert db.accounts.docs[0]["status"] == "active"
    finally:
        app.dependency_overrides.clear()


def test_normal_api_rejects_revoked_token_even_for_existing_deletion(monkeypatch):
    from firebase_admin import auth as firebase_auth

    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    state = {"revoked": False}

    def verify(token, check_revoked=False):
        if state["revoked"] and check_revoked:
            raise firebase_auth.RevokedIdTokenError("revoked")
        return {"uid": "u1", "email_verified": True, "email": "u1@example.com"}

    monkeypatch.setattr(firebase_auth, "verify_id_token", verify)
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    try:
        with TestClient(app) as c:
            headers = {"Authorization": "Bearer original-token", "Idempotency-Key": "del-1"}
            first = c.post("/api/account/delete", headers=headers, json={"confirm": "DELETE"})
            assert first.status_code == 200

            state["revoked"] = True
            normal = c.get("/api/business-profile", headers={"Authorization": "Bearer original-token"})
            assert normal.status_code == 401
            assert normal.json()["detail"]["code"] == "TOKEN_REVOKED"
    finally:
        app.dependency_overrides.clear()


def test_incomplete_firebase_replay_recloses_reactivated_account_and_reanonymizes_profile(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    state = {"fail_disable": True}

    def disable(uid):
        calls.append(("disable", uid))
        if state["fail_disable"]:
            raise RuntimeError("disable failed")

    monkeypatch.setattr("app.core.firebase.disable_firebase_user", disable)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            h = {"Idempotency-Key": "del-1"}
            body = {"confirm": "DELETE"}
            first = c.post("/api/account/delete", headers=h, json=body)
            assert first.status_code == 503
            assert db.accounts.docs[0]["status"] == "closed"
            first_closed_at = db.accounts.docs[0]["closed_at"]
            first_deleted_at = db.business_profiles.docs[0]["deleted_at"]

            # Simulate a racing bootstrap that re-activated the account/profile
            # after Mongo closure committed but before Firebase disable succeeded.
            db.accounts.docs[0]["status"] = "active"
            db.business_profiles.docs[0].update({
                "owner_name": "Owner",
                "business_name": "Biz",
                "registration_status": "regular",
                "gstin": "27ABCDE1234F1Z5",
                "address": "Secret Address",
                "state_code": "27",
            })

            state["fail_disable"] = False
            retry = c.post("/api/account/delete", headers=h, json=body)
            assert retry.status_code == 200
            assert retry.json() == {
                "status": "deleted",
                "account_closed": True,
                "firebase_disabled": True,
                "refresh_tokens_revoked": True,
            }
    finally:
        app.dependency_overrides.clear()

    assert db.accounts.docs[0]["status"] == "closed"
    assert db.accounts.docs[0]["closed_at"] == first_closed_at
    profile = db.business_profiles.docs[0]
    assert profile["owner_name"] == "Deleted Account"
    assert profile["business_name"] == "Deleted Account"
    assert profile["gstin"] is None
    assert profile["deleted_at"] == first_deleted_at
    assert profile["version"] == 3  # initial anonymization + re-anonymization after reactivation
    assert len(db.account_delete_requests.docs) == 1
    assert db.account_delete_requests.docs[0]["response"]["firebase_disabled"] is True
    assert calls.count(("revoke", "u1")) == 1
    assert len(db.quotations.docs) == 1
    assert len(db.invoices.docs) == 1
    assert len(db.quotation_sequences.docs) == 1


def test_bootstrap_rejected_when_anonymized_profile_exists_without_active_account():
    db = FakeDB()
    db.business_profiles.docs.append({
        "_id": ObjectId(),
        "account_uid": "u1",
        "owner_name": "Deleted Account",
        "business_name": "Deleted Account",
        "registration_status": "unregistered",
        "gstin": None,
        "address": "Deleted",
        "state_code": "00",
        "version": 2,
        "deleted_at": "2026-12-25T00:00:00Z",
    })
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post(
                "/api/account/bootstrap",
                headers={"Idempotency-Key": "boot-1"},
                json={"profile": PROFILE},
            )
        assert res.status_code == 403
        assert res.json()["detail"]["code"] == "ACCOUNT_CLOSED"
    finally:
        app.dependency_overrides.clear()
    assert db.accounts.docs == []
    assert db.business_profiles.docs[0]["owner_name"] == "Deleted Account"


def test_account_delete_requests_unique_constraint_scoped_by_uid():
    db = FakeDB()
    db.account_delete_requests.insert_one({"firebase_uid": "u1", "request_id": "del-1"})
    with pytest.raises(DuplicateKeyError):
        db.account_delete_requests.insert_one({"firebase_uid": "u1", "request_id": "del-1"})
    # Same idempotency key for a different UID is allowed.
    db.account_delete_requests.insert_one({"firebase_uid": "u2", "request_id": "del-1"})
    db.account_delete_requests.insert_one({"firebase_uid": "u1", "request_id": "del-2"})
    assert len(db.account_delete_requests.docs) == 3


def test_delete_account_duplicate_key_race_replays_winning_response(monkeypatch):
    db = FakeDB()
    _seed_account_with_records(db)
    calls = []
    monkeypatch.setattr("app.core.firebase.disable_firebase_user", lambda uid: calls.append(("disable", uid)))
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda uid: calls.append(("revoke", uid)))

    original_insert = db.account_delete_requests.insert_one
    winner_response = {
        "status": "deleted",
        "account_closed": True,
        "firebase_disabled": True,
        "refresh_tokens_revoked": True,
    }

    def racing_insert(doc, session=None):
        # Another concurrent request committed this same (firebase_uid, request_id)
        # just before our insert, so the unique index rejects our insert.
        db.account_delete_requests.docs.append({
            **doc,
            "_id": ObjectId(),
            "response": winner_response,
        })
        return original_insert(doc, session=session)

    monkeypatch.setattr(db.account_delete_requests, "insert_one", racing_insert)
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user_for_account_deletion] = as_user("u1")
    try:
        with TestClient(app) as c:
            res = c.post("/api/account/delete", headers={"Idempotency-Key": "del-race"}, json={"confirm": "DELETE"})
        assert res.status_code == 200
        assert res.json() == winner_response
    finally:
        app.dependency_overrides.clear()

    assert len(db.account_delete_requests.docs) == 1
    assert calls == []  # replay of complete response repeats no Firebase side effects
    assert db.accounts.docs[0]["status"] == "closed"
    assert len(db.quotations.docs) == 1
    assert len(db.invoices.docs) == 1
    assert len(db.quotation_sequences.docs) == 1
