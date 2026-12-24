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
    db_name = os.environ["MONGODB_TEST_DATABASE"]
    if db_name in {"quoteflow", "prod", "production"}:
        raise RuntimeError("Refusing to run integration tests against a non-test database name")
    client = MongoClient(uri, serverSelectionTimeoutMS=8000)
    db = client[db_name]
    # clean only test collections
    for name in [
        "accounts","business_profiles","bootstrap_requests","profile_update_requests",
        "clients","client_mutations","quotations","quotation_mutations","quotation_sequences",
        "invoices","invoice_mutations"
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
        "clients","client_mutations","quotations","quotation_mutations","quotation_sequences",
        "invoices","invoice_mutations"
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

from app.core.auth import get_verified_user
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
        "clients", "client_mutations", "quotations", "quotation_mutations", "quotation_sequences",
        "invoices", "invoice_mutations",
    ]:
        real_db[name].delete_many({"_test_marker": marker})
    # also clean account/profile records created for test users
    for name in ["accounts", "business_profiles", "bootstrap_requests", "profile_update_requests"]:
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
        "tax_summary": {"grandTotal": 118, "_test_marker": marker},
        "computed_items": [{"description": f"Svc-{marker}", "lineTotal": 118, "_test_marker": marker}],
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
