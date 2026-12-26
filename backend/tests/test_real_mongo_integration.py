"""
Opt-in integration tests against an explicitly configured isolated MongoDB test database.

These tests are SKIPPED unless MONGODB_TEST_URI and MONGODB_TEST_DATABASE are set.
They MUST NOT be pointed at production data. The test database is cleaned (only
collections used by these tests) before/after each test.

They are intended to verify real MongoDB transaction/idempotency behavior.
"""
from __future__ import annotations

import os
import threading
import uuid

import pytest
from pymongo import MongoClient
from pymongo.errors import DuplicateKeyError, OperationFailure, PyMongoError

RUN = bool(os.getenv("MONGODB_TEST_URI") and os.getenv("MONGODB_TEST_DATABASE"))
pytestmark = pytest.mark.skipif(not RUN, reason="MONGODB_TEST_URI/MONGODB_TEST_DATABASE not set (isolated test DB required)")


@pytest.fixture
def real_db():
    uri = os.environ["MONGODB_TEST_URI"]
    db_name = os.environ["MONGODB_TEST_DATABASE"].strip()
    if not db_name or db_name in {"quoteflow", "prod", "production"} or "test" not in db_name.lower():
        raise RuntimeError(
            "Refusing to run integration tests: MONGODB_TEST_DATABASE must be an "
            "isolated test database name containing 'test'"
        )
    client = MongoClient(uri, serverSelectionTimeoutMS=8000)
    db = client[db_name]
    # clean only test collections
    for name in [
        "accounts","business_profiles","bootstrap_requests","profile_update_requests",
        "account_delete_requests",
        "clients","client_mutations","quotations","quotation_mutations","quotation_sequences",
        "invoices","invoice_mutations","rate_limit_buckets"
    ]:
        db[name].delete_many({})

    # Use existing production index initializers (no test-only index definitions).
    from app.routers.account import _ensure_account_indexes
    from app.routers.clients import _ensure_indexes as _ensure_client_indexes
    from app.routers.invoices import _ensure_indexes as _ensure_invoice_indexes
    from app.routers.quotations import _ensure_indexes as _ensure_quotation_indexes

    _ensure_account_indexes(db)
    _ensure_client_indexes(db)
    _ensure_invoice_indexes(db)
    _ensure_quotation_indexes(db)

    yield db
    for name in [
        "accounts","business_profiles","bootstrap_requests","profile_update_requests",
        "account_delete_requests",
        "clients","client_mutations","quotations","quotation_mutations","quotation_sequences",
        "invoices","invoice_mutations","rate_limit_buckets"
    ]:
        db[name].delete_many({})
    client.close()


def test_transactions_supported(real_db):
    from app.db.transactions import run_in_transaction
    def work(session):
        real_db.clients.insert_one({"_t": 1}, session=session)
        real_db.client_mutations.insert_one({"_t": 1}, session=session)
        return True
    assert run_in_transaction(real_db, work) is True
    assert real_db.clients.count_documents({"_t": 1}) == 1
    assert real_db.client_mutations.count_documents({"_t": 1}) == 1


class _RollbackSentinel(Exception):
    pass


def test_transaction_rolls_back_resource_and_idempotency_record(real_db):
    from app.db.transactions import run_in_transaction

    marker = f"rollback-{uuid.uuid4()}"
    client_doc = {"_test_marker": marker, "kind": "client"}
    mutation_doc = {"_test_marker": marker, "kind": "mutation"}

    with pytest.raises(_RollbackSentinel):
        def work(session):
            real_db.clients.insert_one(client_doc, session=session)
            real_db.client_mutations.insert_one(mutation_doc, session=session)
            # Both inserts happened in-tx; abort must roll them back.
            raise _RollbackSentinel("force rollback")

        run_in_transaction(real_db, work)

    assert real_db.clients.count_documents({"_test_marker": marker}) == 0
    assert real_db.client_mutations.count_documents({"_test_marker": marker}) == 0


def _has_unique_account_request_index(db, collection_name: str) -> bool:
    for idx in db[collection_name].list_indexes():
        key = list(idx.get("key", {}).items())
        if key == [("account_uid", 1), ("request_id", 1)] and idx.get("unique") is True:
            return True
    return False


def test_concurrent_same_idempotency_key_creates_single_resource_and_record(real_db):
    from app.db.transactions import run_in_transaction

    marker = f"concurrency-{uuid.uuid4()}"
    account_uid = f"acct-{marker}"
    request_id = f"req-{marker}"
    now = "2026-12-27T00:00:00Z"

    missing = [
        name for name in ("client_mutations",)
        if not _has_unique_account_request_index(real_db, name)
    ]
    if missing:
        pytest.fail(
            "Required unique index missing for real concurrency/idempotency test: "
            f"{missing} must have unique index on ('account_uid', 1), ('request_id', 1). "
            "Test was not modified to create indexes."
        )

    barrier = threading.Barrier(2)
    results: list[dict] = []
    errors: list[BaseException] = []
    lock = threading.Lock()

    def worker(worker_id: int) -> None:
        try:
            barrier.wait(timeout=20)

            def work(session):
                # Match actual production shape/collections/fields used by client create idempotency.
                existing = real_db.client_mutations.find_one(
                    {"account_uid": account_uid, "request_id": request_id},
                    session=session,
                )
                if existing:
                    return {"status": "replay", "worker": worker_id}

                client_doc = {
                    "account_uid": account_uid,
                    "name": f"Client-{marker}",
                    "phone": "9999999999",
                    "business_name": None,
                    "email": None,
                    "gstin": None,
                    "billing_address": None,
                    "version": 1,
                    "created_at": now,
                    "updated_at": now,
                    "_test_marker": marker,
                    "_test_worker": worker_id,
                }
                inserted = real_db.clients.insert_one(client_doc, session=session)
                mutation_doc = {
                    "account_uid": account_uid,
                    "request_id": request_id,
                    "operation": "create",
                    "fingerprint": f"fp-{marker}",
                    "resource_id": str(inserted.inserted_id),
                    "response": {"id": str(inserted.inserted_id), "_test_marker": marker},
                    "created_at": now,
                    "updated_at": now,
                    "_test_marker": marker,
                    "_test_worker": worker_id,
                }
                real_db.client_mutations.insert_one(mutation_doc, session=session)
                return {"status": "inserted", "worker": worker_id}

            outcome = run_in_transaction(real_db, work)
            with lock:
                results.append(outcome)
        except BaseException as exc:  # capture for main-thread assertions
            with lock:
                errors.append(exc)

    t1 = threading.Thread(target=worker, args=(1,), name=f"qf-itx-{marker}-1")
    t2 = threading.Thread(target=worker, args=(2,), name=f"qf-itx-{marker}-2")
    t1.start()
    t2.start()
    t1.join(timeout=60)
    t2.join(timeout=60)

    assert not t1.is_alive() and not t2.is_alive(), "Worker thread did not complete"

    # Expected outcomes under real concurrency: one success/replay and possibly one duplicate/conflict error.
    allowed_errors: list[BaseException] = []
    unexpected: list[BaseException] = []
    for exc in errors:
        # Duplicate key on unique idempotency index or transaction conflict/abort can be expected.
        if isinstance(exc, DuplicateKeyError):
            allowed_errors.append(exc)
        elif isinstance(exc, OperationFailure):
            # Transaction write conflicts / transient transaction errors may surface as OperationFailure
            # when retries are exhausted or conflict is surfaced; do not hide unrelated failures.
            msg = str(exc).lower()
            if "writeconflict" in msg or "transienttransactionerror" in msg or "duplicate key" in msg:
                allowed_errors.append(exc)
            else:
                unexpected.append(exc)
        elif isinstance(exc, PyMongoError):
            msg = str(exc).lower()
            if "writeconflict" in msg or "transienttransactionerror" in msg or "duplicate key" in msg:
                allowed_errors.append(exc)
            else:
                unexpected.append(exc)
        else:
            unexpected.append(exc)

    assert not unexpected, f"Unexpected exceptions: {[repr(e) for e in unexpected]}"

    client_docs = list(real_db.clients.find({"_test_marker": marker}))
    mutation_docs = list(real_db.client_mutations.find({"_test_marker": marker}))
    try:
        # Core safety property: no orphaned resource; at most/exactly one committed pair.
        assert len(mutation_docs) == 1, f"Expected exactly 1 idempotency record, got {len(mutation_docs)}"
        assert len(client_docs) == 1, f"Expected exactly 1 resource document, got {len(client_docs)}"
        assert mutation_docs[0].get("account_uid") == account_uid
        assert mutation_docs[0].get("request_id") == request_id
        assert mutation_docs[0].get("resource_id") == str(client_docs[0]["_id"])
        # At least one worker should have observed success/replay; the other may have errored with an allowed conflict.
        assert len(results) >= 1
        assert len(results) + len(allowed_errors) == 2
    finally:
        real_db.client_mutations.delete_many({"_test_marker": marker})
        real_db.clients.delete_many({"_test_marker": marker})


# --- Real API integration coverage (FastAPI routes + real isolated MongoDB) ---

from fastapi.testclient import TestClient

from app.core.auth import get_verified_user, get_verified_user_for_account_deletion
from app.db.mongodb import get_database
from app.main import app as fastapi_app


from contextlib import contextmanager

@contextmanager
def _api_client(real_db):
    # Avoid real Firebase/Mongo startup; use isolated real_db via dependency override.
    fastapi_app.dependency_overrides[get_database] = lambda: real_db
    import app.main as main_mod
    orig_connect = main_mod.connect_mongodb
    orig_close = main_mod.close_mongodb
    orig_init_fb = main_mod.initialize_firebase
    main_mod.connect_mongodb = lambda: None
    main_mod.close_mongodb = lambda: None
    main_mod.initialize_firebase = lambda: None
    try:
        with TestClient(fastapi_app, raise_server_exceptions=False) as client:
            yield client
    finally:
        main_mod.connect_mongodb = orig_connect
        main_mod.close_mongodb = orig_close
        main_mod.initialize_firebase = orig_init_fb
        fastapi_app.dependency_overrides.clear()


def _as_user(uid: str, email: str | None = None):
    def override():
        return {"uid": uid, "email": email or f"{uid}@example.test"}
    return override


def _cleanup_marker(real_db, marker: str):
    # Clean only docs created by this test (marker-based).
    for name in [
        "accounts", "business_profiles", "bootstrap_requests", "profile_update_requests",
        "account_delete_requests",
        "clients", "client_mutations", "quotations", "quotation_mutations", "quotation_sequences",
        "invoices", "invoice_mutations", "rate_limit_buckets",
    ]:
        real_db[name].delete_many({"_test_marker": marker})
    # also clean account/profile records created for test users
    for name in ["accounts", "business_profiles", "bootstrap_requests", "profile_update_requests", "account_delete_requests"]:
        real_db[name].delete_many({"firebase_uid": {"$regex": f"^{marker}"}})
    for name in ["clients", "quotations", "invoices", "client_mutations", "quotation_mutations", "invoice_mutations", "quotation_sequences"]:
        real_db[name].delete_many({"account_uid": {"$regex": f"^{marker}"}})


def _seed_active_account(real_db, uid: str, marker: str):
    real_db.accounts.insert_one({"firebase_uid": uid, "status": "active", "_test_marker": marker})


def _make_client_payload(marker: str, name="Acme"):
    return {"name": name, "phone": "9999999999", "business_name": f"Biz-{marker}", "email": None, "gstin": None, "billing_address": None}


def _make_quote_payload(marker: str):
    return {
        "client_id": None,
        "client_snapshot": {"name": f"Acme-{marker}", "business_name": None, "phone": "9999999999", "email": None, "billing_address": None, "gstin": None},
        "items": [{"description": f"Svc-{marker}", "quantity": 1, "unit_rate": 100, "discount_percent": 0}],
        "notes": marker,
        "discount_percent": 0,
    }


def _make_invoice_payload(marker: str):
    return {
        "document_type": "tax_invoice",
        "client_id": None,
        "client_snapshot": {"name": f"Acme-{marker}", "businessName": None, "phone": "9999999999", "email": None, "billingAddress": None, "gstin": None},
        "supplier_snapshot": {"name": "Owner", "businessName": f"Biz-{marker}", "gstin": "27AABCU9603R1ZM", "address": "Mumbai", "stateCode": "27"},
        "place_of_supply": "27",
        "is_inter_state": False,
        "items": [{"description": f"Svc-{marker}", "hsn_sac": None, "quantity": 1, "unit_rate": 100, "discount_percent": 0, "supply_treatment": "taxable", "gst_rate_percent": 18}],
        "notes": marker,
        "terms": None,
        "source_quotation_id": None,
        "tax_summary": {"grandTotal": 118},
        "computed_items": [{"description": f"Svc-{marker}", "lineTotal": 118}],
    }


def test_api_account_a_cannot_access_account_b_resources(real_db):
    marker = f"api-iso-{uuid.uuid4()}"
    uid_a, uid_b = f"{marker}-a", f"{marker}-b"
    _seed_active_account(real_db, uid_a, marker)
    _seed_active_account(real_db, uid_b, marker)
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid_a)
            r_client = c.post("/api/clients", headers={"Idempotency-Key": f"{marker}-c1"}, json={"client": _make_client_payload(marker)})
            r_quote = c.post("/api/quotations", headers={"Idempotency-Key": f"{marker}-q1"}, json={"quotation": _make_quote_payload(marker)})
            r_inv = c.post("/api/invoices", headers={"Idempotency-Key": f"{marker}-i1"}, json={"invoice": _make_invoice_payload(marker)})
            assert r_client.status_code == 200
            assert r_quote.status_code == 200
            assert r_inv.status_code == 200
            client_id = r_client.json()["id"]
            quote_id = r_quote.json()["id"]
            inv_id = r_inv.json()["id"]

            # switch to account B
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid_b)
            # reads
            assert c.get(f"/api/clients/{client_id}").status_code == 404
            assert c.get(f"/api/quotations/{quote_id}").status_code == 404
            assert c.get(f"/api/invoices/{inv_id}").status_code == 404
            # updates
            assert c.put(f"/api/clients/{client_id}", headers={"Idempotency-Key": f"{marker}-u1"}, json={"expected_version": 1, "client": _make_client_payload(marker, name="Hacked")}).status_code == 404
            assert c.put(f"/api/quotations/{quote_id}", headers={"Idempotency-Key": f"{marker}-u2"}, json={"expected_version": 1, "quotation": _make_quote_payload(marker)}).status_code == 404
            assert c.put(f"/api/invoices/{inv_id}", headers={"Idempotency-Key": f"{marker}-u3"}, json={"expected_version": 1, "invoice": _make_invoice_payload(marker)}).status_code == 404
            # deletes
            assert c.delete(f"/api/clients/{client_id}?expected_version=1", headers={"Idempotency-Key": f"{marker}-d1"}).status_code == 404
            assert c.delete(f"/api/quotations/{quote_id}?expected_version=1", headers={"Idempotency-Key": f"{marker}-d2"}).status_code == 404
            assert c.delete(f"/api/invoices/{inv_id}?expected_version=1", headers={"Idempotency-Key": f"{marker}-d3"}).status_code == 404

            # Account A resources remain intact
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid_a)
            assert c.get(f"/api/clients/{client_id}").status_code == 200
            assert c.get(f"/api/quotations/{quote_id}").status_code == 200
            assert c.get(f"/api/invoices/{inv_id}").status_code == 200
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_idempotent_replay_and_conflict(real_db):
    marker = f"api-idem-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    _seed_active_account(real_db, uid, marker)
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)
            payload = _make_client_payload(marker)
            key = f"{marker}-same"
            r1 = c.post("/api/clients", headers={"Idempotency-Key": key}, json={"client": payload})
            r2 = c.post("/api/clients", headers={"Idempotency-Key": key}, json={"client": payload})
            assert r1.status_code == 200
            assert r2.status_code == 200
            assert r1.json() == r2.json()

            # different payload same key => 409
            r3 = c.post("/api/clients", headers={"Idempotency-Key": key}, json={"client": _make_client_payload(marker, name="Different")})
            assert r3.status_code == 409
            body = r3.json()
            assert (body.get("detail") or {}).get("code") == "IDEMPOTENCY_KEY_CONFLICT"

            # exactly one resource created
            docs = list(real_db.clients.find({"account_uid": uid, "_test_marker": {"$exists": False}, "name": {"$in": ["Acme", "Different"]}, "business_name": f"Biz-{marker}"}))
            assert len(docs) == 1
            # exactly one mutation record for that key
            muts = list(real_db.client_mutations.find({"account_uid": uid, "request_id": key}))
            assert len(muts) == 1
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_concurrent_identical_create_requests_leave_single_resource(real_db):
    marker = f"api-conc-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    _seed_active_account(real_db, uid, marker)
    barrier = threading.Barrier(2)
    responses: list = []
    errors: list[BaseException] = []
    lock = threading.Lock()

    payload = _make_client_payload(marker)
    key = f"{marker}-idem"

    import app.main as main_mod
    orig_connect = main_mod.connect_mongodb
    orig_close = main_mod.close_mongodb
    orig_init_fb = main_mod.initialize_firebase
    main_mod.connect_mongodb = lambda: None
    main_mod.close_mongodb = lambda: None
    main_mod.initialize_firebase = lambda: None

    def worker():
        try:
            barrier.wait(timeout=20)
            with TestClient(fastapi_app, raise_server_exceptions=False) as c:
                fastapi_app.dependency_overrides[get_database] = lambda: real_db
                fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)
                resp = c.post("/api/clients", headers={"Idempotency-Key": key}, json={"client": payload})
                with lock:
                    responses.append((resp.status_code, resp.json()))
        except BaseException as exc:
            with lock:
                errors.append(exc)

    try:
        t1 = threading.Thread(target=worker)
        t2 = threading.Thread(target=worker)
        t1.start(); t2.start()
        t1.join(timeout=60); t2.join(timeout=60)

        assert not t1.is_alive() and not t2.is_alive()
        assert not errors, f"Unexpected worker errors: {[repr(e) for e in errors]}"
        assert len(responses) == 2
        statuses = sorted([s for s, _ in responses])
        # Both may succeed (one created, one replayed) or one may surface conflict; no orphan.
        assert all(s in (200, 409) for s in statuses)
        assert 200 in statuses

        client_docs = list(real_db.clients.find({"account_uid": uid, "business_name": f"Biz-{marker}"}))
        mutation_docs = list(real_db.client_mutations.find({"account_uid": uid, "request_id": key}))
        assert len(mutation_docs) == 1, f"Expected 1 mutation record, got {len(mutation_docs)}"
        assert len(client_docs) == 1, f"Expected 1 client resource, got {len(client_docs)} (possible orphan from tx retry)"
        ok_bodies = [body for s, body in responses if s == 200]
        if len(ok_bodies) == 2:
            assert ok_bodies[0] == ok_bodies[1]
    finally:
        fastapi_app.dependency_overrides.clear()
        main_mod.connect_mongodb = orig_connect
        main_mod.close_mongodb = orig_close
        main_mod.initialize_firebase = orig_init_fb
        _cleanup_marker(real_db, marker)


def test_api_closed_account_cannot_access_or_bootstrap(real_db):
    marker = f"api-closed-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    real_db.accounts.insert_one({"firebase_uid": uid, "status": "closed", "_test_marker": marker})
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)
            # protected endpoints
            r1 = c.get("/api/clients")
            r2 = c.get("/api/quotations")
            r3 = c.get("/api/invoices")
            r4 = c.get("/api/business-profile")
            for r in (r1, r2, r3, r4):
                assert r.status_code == 403
                assert (r.json().get("detail") or {}).get("code") == "ACCOUNT_CLOSED"

            # bootstrap attempt must not reactivate/create
            payload = {
                "profile": {
                    "owner_name": "Owner",
                    "business_name": f"Biz-{marker}",
                    "registration_status": "unregistered",
                    "gstin": None,
                    "address": "Mumbai",
                    "state_code": "27",
                }
            }
            r5 = c.post("/api/account/bootstrap", headers={"Idempotency-Key": f"{marker}-boot"}, json=payload)
            assert r5.status_code == 403
            assert (r5.json().get("detail") or {}).get("code") == "ACCOUNT_CLOSED"

            # no reactivation / no profile created
            acct = real_db.accounts.find_one({"firebase_uid": uid})
            assert acct is not None and acct.get("status") == "closed"
            assert real_db.business_profiles.count_documents({"account_uid": uid}) == 0
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def _seed_account_delete_records(real_db, uid: str, marker: str) -> None:
    real_db.accounts.insert_one({
        "firebase_uid": uid,
        "status": "active",
        "created_at": "2026-01-01T00:00:00Z",
        "updated_at": "2026-01-01T00:00:00Z",
        "_test_marker": marker,
    })
    real_db.business_profiles.insert_one({
        "account_uid": uid,
        "owner_name": "Owner Secret",
        "business_name": "Secret Business",
        "registration_status": "regular",
        "gstin": "27ABCDE1234F1Z5",
        "address": "Secret Address",
        "state_code": "27",
        "version": 1,
        "_test_marker": marker,
    })
    real_db.bootstrap_requests.insert_one({
        "firebase_uid": uid,
        "request_id": f"{marker}-boot",
        "operation": "bootstrap",
        "fingerprint": "fp",
        "response": {"status": "active"},
        "_test_marker": marker,
    })
    real_db.profile_update_requests.insert_one({
        "firebase_uid": uid,
        "request_id": f"{marker}-upd",
        "operation": "update_profile",
        "resource_id": uid,
        "fingerprint": "fp",
        "response": {"id": "profile"},
        "_test_marker": marker,
    })
    real_db.clients.insert_one({
        "_id": f"{marker}-client",
        "account_uid": uid,
        "name": "Acme",
        "version": 1,
        "_test_marker": marker,
    })
    real_db.quotations.insert_one({
        "_id": f"{marker}-quote",
        "account_uid": uid,
        "quotation_number": "QTN-2026-0001",
        "status": "draft",
        "version": 1,
        "_test_marker": marker,
    })
    real_db.invoices.insert_one({
        "_id": f"{marker}-invoice",
        "account_uid": uid,
        "invoice_number": None,
        "status": "draft",
        "version": 1,
        "_test_marker": marker,
    })
    real_db.quotation_sequences.insert_one({
        "account_uid": uid,
        "year": 2026,
        "seq": 1,
        "_test_marker": marker,
    })
    for name in ("client_mutations", "quotation_mutations", "invoice_mutations"):
        real_db[name].insert_one({
            "account_uid": uid,
            "request_id": f"{marker}-{name}",
            "operation": "create",
            "fingerprint": "fp",
            "resource_id": "x",
            "response": {"id": "x"},
            "_test_marker": marker,
        })


def _patch_firebase(monkeypatch, calls: list, fail_revoke: dict | None = None):
    state = fail_revoke or {"fail": False}

    def disable(uid):
        calls.append(("disable", uid))

    def revoke(uid):
        calls.append(("revoke", uid))
        if state["fail"]:
            raise RuntimeError("revoke failed")

    monkeypatch.setattr("app.core.firebase.disable_firebase_user", disable)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", revoke)


def test_api_account_delete_closes_anonymizes_and_retains_financial_records(real_db, monkeypatch):
    marker = f"api-del-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    calls: list = []
    _patch_firebase(monkeypatch, calls)
    _seed_account_delete_records(real_db, uid, marker)
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user_for_account_deletion] = _as_user(uid)
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)
            res = c.post(
                "/api/account/delete",
                headers={"Idempotency-Key": f"{marker}-del"},
                json={"confirm": "DELETE"},
            )
        assert res.status_code == 200
        assert res.json() == {
            "status": "deleted",
            "account_closed": True,
            "firebase_disabled": True,
            "refresh_tokens_revoked": True,
        }
        assert calls == [("disable", uid), ("revoke", uid)]

        account = real_db.accounts.find_one({"firebase_uid": uid})
        assert account is not None
        assert account["status"] == "closed"
        assert account.get("closed_at") is not None
        assert account.get("deletion_requested_at") is not None

        profile = real_db.business_profiles.find_one({"account_uid": uid})
        assert profile is not None
        assert profile["owner_name"] == "Deleted Account"
        assert profile["business_name"] == "Deleted Account"
        assert profile["gstin"] is None
        assert profile["address"] == "Deleted"
        assert profile["state_code"] == "00"
        assert profile.get("deleted_at") is not None

        # Financial/statutory records and audit mutation records are preserved.
        assert real_db.clients.count_documents({"account_uid": uid, "name": "Acme"}) == 1
        assert real_db.quotations.count_documents({"account_uid": uid, "quotation_number": "QTN-2026-0001"}) == 1
        assert real_db.invoices.count_documents({"account_uid": uid, "status": "draft"}) == 1
        assert real_db.quotation_sequences.count_documents({"account_uid": uid, "year": 2026, "seq": 1}) == 1
        assert real_db.client_mutations.count_documents({"account_uid": uid}) == 1
        assert real_db.quotation_mutations.count_documents({"account_uid": uid}) == 1
        assert real_db.invoice_mutations.count_documents({"account_uid": uid}) == 1

        # Non-financial bootstrap/profile-update request records are removed.
        assert real_db.bootstrap_requests.count_documents({"firebase_uid": uid}) == 0
        assert real_db.profile_update_requests.count_documents({"firebase_uid": uid}) == 0

        delete_request = real_db.account_delete_requests.find_one({"firebase_uid": uid, "request_id": f"{marker}-del"})
        assert delete_request is not None
        assert delete_request["response"]["firebase_disabled"] is True
        assert delete_request["response"]["refresh_tokens_revoked"] is True
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_account_delete_retries_idempotently_after_partial_failure(real_db, monkeypatch):
    marker = f"api-del-retry-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    calls: list = []
    state = {"fail": True}
    _patch_firebase(monkeypatch, calls, state)
    _seed_account_delete_records(real_db, uid, marker)
    headers = {"Idempotency-Key": f"{marker}-del"}
    body = {"confirm": "DELETE"}
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user_for_account_deletion] = _as_user(uid)
            first = c.post("/api/account/delete", headers=headers, json=body)
            assert first.status_code == 503
            assert first.json()["detail"]["code"] == "ACCOUNT_DELETE_TOKEN_REVOKE_FAILED"
            account = real_db.accounts.find_one({"firebase_uid": uid})
            assert account is not None and account["status"] == "closed"
            first_closed_at = account["closed_at"]
            assert real_db.quotations.count_documents({"account_uid": uid}) == 1
            assert real_db.invoices.count_documents({"account_uid": uid}) == 1

            state["fail"] = False
            retry = c.post("/api/account/delete", headers=headers, json=body)
            assert retry.status_code == 200
            assert retry.json()["refresh_tokens_revoked"] is True

            # Lost-response style replay: same key returns identical success without side effects.
            calls_before_replay = list(calls)
            replay = c.post("/api/account/delete", headers=headers, json=body)
            assert replay.status_code == 200
            assert replay.json() == retry.json()
            assert calls == calls_before_replay

        assert calls.count(("disable", uid)) == 2
        assert calls.count(("revoke", uid)) == 2
        account = real_db.accounts.find_one({"firebase_uid": uid})
        assert account is not None and account["status"] == "closed"
        assert account["closed_at"] == first_closed_at
        assert real_db.account_delete_requests.count_documents({"firebase_uid": uid}) == 1
        delete_request = real_db.account_delete_requests.find_one({"firebase_uid": uid})
        assert delete_request["response"]["firebase_disabled"] is True
        assert delete_request["response"]["refresh_tokens_revoked"] is True
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_account_delete_prevents_closed_account_access_and_reactivation(real_db, monkeypatch):
    marker = f"api-del-closed-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    calls: list = []
    _patch_firebase(monkeypatch, calls)
    _seed_account_delete_records(real_db, uid, marker)
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user_for_account_deletion] = _as_user(uid)
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)
            deleted = c.post(
                "/api/account/delete",
                headers={"Idempotency-Key": f"{marker}-del"},
                json={"confirm": "DELETE"},
            )
            assert deleted.status_code == 200

            for response in (
                c.get("/api/clients"),
                c.get("/api/quotations"),
                c.get("/api/invoices"),
                c.get("/api/business-profile"),
            ):
                assert response.status_code == 403
                assert (response.json().get("detail") or {}).get("code") == "ACCOUNT_CLOSED"

            bootstrap = c.post(
                "/api/account/bootstrap",
                headers={"Idempotency-Key": f"{marker}-boot-2"},
                json={"profile": {
                    "owner_name": "Owner",
                    "business_name": "Reactivated Biz",
                    "registration_status": "unregistered",
                    "gstin": None,
                    "address": "Mumbai",
                    "state_code": "27",
                }},
            )
            assert bootstrap.status_code == 403
            assert (bootstrap.json().get("detail") or {}).get("code") == "ACCOUNT_CLOSED"

        account = real_db.accounts.find_one({"firebase_uid": uid})
        assert account is not None and account["status"] == "closed"
        profile = real_db.business_profiles.find_one({"account_uid": uid})
        assert profile is not None
        assert profile["owner_name"] == "Deleted Account"
        assert profile["business_name"] == "Deleted Account"
        assert real_db.business_profiles.count_documents({"account_uid": uid}) == 1
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_account_delete_incomplete_replay_recloses_account_and_profile(real_db, monkeypatch):
    marker = f"api-del-replay-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    calls: list = []
    state = {"fail_disable": True}

    def disable(u):
        calls.append(("disable", u))
        if state["fail_disable"]:
            raise RuntimeError("disable failed")

    monkeypatch.setattr("app.core.firebase.disable_firebase_user", disable)
    monkeypatch.setattr("app.core.firebase.revoke_firebase_refresh_tokens", lambda u: calls.append(("revoke", u)))
    _seed_account_delete_records(real_db, uid, marker)
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user_for_account_deletion] = _as_user(uid)
            headers = {"Idempotency-Key": f"{marker}-del"}
            body = {"confirm": "DELETE"}
            first = c.post("/api/account/delete", headers=headers, json=body)
            assert first.status_code == 503
            first_closed_at = real_db.accounts.find_one({"firebase_uid": uid})["closed_at"]
            first_deleted_at = real_db.business_profiles.find_one({"account_uid": uid})["deleted_at"]

            # Simulate a racing bootstrap re-activating account and profile before retry.
            real_db.accounts.update_one({"firebase_uid": uid}, {"$set": {"status": "active"}})
            real_db.business_profiles.update_one({"account_uid": uid}, {"$set": {
                "owner_name": "Owner Secret",
                "business_name": "Secret Business",
                "registration_status": "regular",
                "gstin": "27ABCDE1234F1Z5",
                "address": "Secret Address",
                "state_code": "27",
            }})

            state["fail_disable"] = False
            retry = c.post("/api/account/delete", headers=headers, json=body)
            assert retry.status_code == 200
            assert retry.json() == {
                "status": "deleted",
                "account_closed": True,
                "firebase_disabled": True,
                "refresh_tokens_revoked": True,
            }

        account = real_db.accounts.find_one({"firebase_uid": uid})
        assert account is not None and account["status"] == "closed"
        assert account["closed_at"] == first_closed_at
        profile = real_db.business_profiles.find_one({"account_uid": uid})
        assert profile is not None
        assert profile["owner_name"] == "Deleted Account"
        assert profile["gstin"] is None
        assert profile["deleted_at"] == first_deleted_at
        assert profile["version"] == 3
        assert calls.count(("revoke", uid)) == 1
        assert real_db.account_delete_requests.count_documents({"firebase_uid": uid, "request_id": f"{marker}-del"}) == 1
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_bootstrap_rejects_anonymized_profile_without_active_account(real_db):
    marker = f"api-boot-placeholder-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    real_db.business_profiles.insert_one({
        "account_uid": uid,
        "owner_name": "Deleted Account",
        "business_name": "Deleted Account",
        "registration_status": "unregistered",
        "gstin": None,
        "address": "Deleted",
        "state_code": "00",
        "version": 2,
        "deleted_at": "2026-12-25T00:00:00Z",
        "_test_marker": marker,
    })
    try:
        with _api_client(real_db) as c:
            fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)
            res = c.post(
                "/api/account/bootstrap",
                headers={"Idempotency-Key": f"{marker}-boot"},
                json={"profile": {
                    "owner_name": "Owner",
                    "business_name": "Reactivated Biz",
                    "registration_status": "unregistered",
                    "gstin": None,
                    "address": "Mumbai",
                    "state_code": "27",
                }},
            )
            assert res.status_code == 403
            assert res.json()["detail"]["code"] == "ACCOUNT_CLOSED"
        assert real_db.accounts.count_documents({"firebase_uid": uid}) == 0
        assert real_db.business_profiles.find_one({"account_uid": uid})["owner_name"] == "Deleted Account"
    finally:
        fastapi_app.dependency_overrides.clear()
        _cleanup_marker(real_db, marker)


def test_api_concurrent_same_key_account_delete_creates_one_request_and_preserves_financial_records(real_db, monkeypatch):
    marker = f"api-del-conc-{uuid.uuid4()}"
    uid = f"{marker}-u1"
    calls: list = []
    _patch_firebase(monkeypatch, calls)
    _seed_account_delete_records(real_db, uid, marker)
    barrier = threading.Barrier(2)
    responses: list = []
    errors: list[BaseException] = []
    lock = threading.Lock()
    headers = {"Idempotency-Key": f"{marker}-del"}
    body = {"confirm": "DELETE"}

    import app.main as main_mod
    orig_connect = main_mod.connect_mongodb
    orig_close = main_mod.close_mongodb
    orig_init_fb = main_mod.initialize_firebase
    main_mod.connect_mongodb = lambda: None
    main_mod.close_mongodb = lambda: None
    main_mod.initialize_firebase = lambda: None
    fastapi_app.dependency_overrides[get_database] = lambda: real_db
    fastapi_app.dependency_overrides[get_verified_user_for_account_deletion] = _as_user(uid)
    fastapi_app.dependency_overrides[get_verified_user] = _as_user(uid)

    def worker():
        try:
            barrier.wait(timeout=20)
            with TestClient(fastapi_app, raise_server_exceptions=False) as c:
                resp = c.post("/api/account/delete", headers=headers, json=body)
                with lock:
                    responses.append((resp.status_code, resp.json()))
        except BaseException as exc:
            with lock:
                errors.append(exc)

    try:
        t1 = threading.Thread(target=worker)
        t2 = threading.Thread(target=worker)
        t1.start()
        t2.start()
        t1.join(timeout=60)
        t2.join(timeout=60)

        assert not t1.is_alive() and not t2.is_alive(), "Worker thread did not complete"
        assert not errors, f"Unexpected worker errors: {[repr(e) for e in errors]}"
        assert len(responses) == 2
        statuses = [s for s, _ in responses]
        assert all(s in (200, 409) for s in statuses)
        assert 200 in statuses
        ok_bodies = [b for s, b in responses if s == 200]
        if len(ok_bodies) == 2:
            assert ok_bodies[0] == ok_bodies[1]

        delete_requests = list(real_db.account_delete_requests.find({"firebase_uid": uid, "request_id": f"{marker}-del"}))
        assert len(delete_requests) == 1
        assert delete_requests[0]["response"] == {
            "status": "deleted",
            "account_closed": True,
            "firebase_disabled": True,
            "refresh_tokens_revoked": True,
        }
        accounts = list(real_db.accounts.find({"firebase_uid": uid}))
        assert len(accounts) == 1 and accounts[0]["status"] == "closed"
        profile = real_db.business_profiles.find_one({"account_uid": uid})
        assert profile is not None and profile["owner_name"] == "Deleted Account" and profile["gstin"] is None
        assert real_db.bootstrap_requests.count_documents({"firebase_uid": uid}) == 0
        assert real_db.profile_update_requests.count_documents({"firebase_uid": uid}) == 0

        # Financial/statutory records and audit mutations are preserved.
        assert real_db.clients.count_documents({"account_uid": uid, "name": "Acme"}) == 1
        assert real_db.quotations.count_documents({"account_uid": uid, "quotation_number": "QTN-2026-0001"}) == 1
        assert real_db.invoices.count_documents({"account_uid": uid, "status": "draft"}) == 1
        assert real_db.quotation_sequences.count_documents({"account_uid": uid, "year": 2026, "seq": 1}) == 1
        for name in ("client_mutations", "quotation_mutations", "invoice_mutations"):
            assert real_db[name].count_documents({"account_uid": uid}) == 1

        # Firebase disable/revoke are idempotent and bounded by the two workers.
        assert 1 <= calls.count(("disable", uid)) <= 2
        assert 1 <= calls.count(("revoke", uid)) <= 2

        with TestClient(fastapi_app, raise_server_exceptions=False) as c:
            boot = c.post(
                "/api/account/bootstrap",
                headers={"Idempotency-Key": f"{marker}-boot-after"},
                json={"profile": {
                    "owner_name": "Owner",
                    "business_name": "Reactivated Biz",
                    "registration_status": "unregistered",
                    "gstin": None,
                    "address": "Mumbai",
                    "state_code": "27",
                }},
            )
            assert boot.status_code == 403
            assert boot.json()["detail"]["code"] == "ACCOUNT_CLOSED"
    finally:
        fastapi_app.dependency_overrides.clear()
        main_mod.connect_mongodb = orig_connect
        main_mod.close_mongodb = orig_close
        main_mod.initialize_firebase = orig_init_fb
        _cleanup_marker(real_db, marker)
