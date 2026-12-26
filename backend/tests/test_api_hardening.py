from __future__ import annotations

from copy import deepcopy

from bson import ObjectId
from fastapi.testclient import TestClient

from app.core.auth import get_verified_user
from app.core.config import MAX_REQUEST_BODY_BYTES
from app.db.mongodb import get_database
from app.main import app
from tests.fakes import FakeDB


def as_user(uid: str):
    def override():
        return {"uid": uid, "email": f"{uid}@example.com"}

    return override


def _setup_db() -> FakeDB:
    db = FakeDB()
    db.accounts.docs.append({"_id": ObjectId(), "firebase_uid": "u1", "status": "active"})
    db.accounts.docs.append({"_id": ObjectId(), "firebase_uid": "u2", "status": "active"})
    return db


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
    "items": [
        {
            "description": "Svc",
            "quantity": 1,
            "unit_rate": 100,
            "discount_percent": 0,
        }
    ],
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


def _client_for_user(db: FakeDB, uid: str = "u1"):
    app.dependency_overrides[get_database] = lambda: db
    app.dependency_overrides[get_verified_user] = as_user(uid)


def test_authenticated_rate_limit_blocks_abusive_requests_and_isolates_users(monkeypatch):
    import app.core.rate_limit as rl

    monkeypatch.setattr(rl, "AUTHENTICATED_MAX_REQUESTS", 2)
    monkeypatch.setattr(rl, "UNAUTHENTICATED_MAX_REQUESTS", 100)
    monkeypatch.setattr(rl, "WINDOW_SECONDS", 60)
    db = _setup_db()
    _client_for_user(db, "u1")
    try:
        with TestClient(app) as c:
            assert c.get("/api/clients").status_code == 200
            assert c.get("/api/clients").status_code == 200
            limited = c.get("/api/clients")
            assert limited.status_code == 429
            assert limited.json()["detail"]["code"] == "RATE_LIMITED"
            assert int(limited.headers["Retry-After"]) >= 1

            app.dependency_overrides[get_verified_user] = as_user("u2")
            assert c.get("/api/clients").status_code == 200
    finally:
        app.dependency_overrides.clear()


def test_unauthenticated_requests_are_rate_limited_separately_by_ip(monkeypatch):
    import app.core.rate_limit as rl

    monkeypatch.setattr(rl, "AUTHENTICATED_MAX_REQUESTS", 100)
    monkeypatch.setattr(rl, "UNAUTHENTICATED_MAX_REQUESTS", 2)
    monkeypatch.setattr(rl, "WINDOW_SECONDS", 60)
    db = _setup_db()
    app.dependency_overrides[get_database] = lambda: db
    try:
        with TestClient(app) as c:
            first = c.get("/api/clients")
            second = c.get("/api/clients")
            third = c.get("/api/clients")
            assert first.status_code == 401
            assert second.status_code == 401
            assert third.status_code == 429
            assert third.json()["detail"]["code"] == "RATE_LIMITED"
    finally:
        app.dependency_overrides.clear()


def test_rate_limit_storage_failure_fails_closed(monkeypatch):
    import app.core.rate_limit as rl

    monkeypatch.setattr(rl, "AUTHENTICATED_MAX_REQUESTS", 10)
    monkeypatch.setattr(rl, "UNAUTHENTICATED_MAX_REQUESTS", 10)
    db = _setup_db()
    _client_for_user(db, "u1")

    def boom(*args, **kwargs):
        raise RuntimeError("limiter storage unavailable")

    monkeypatch.setattr(db.rate_limit_buckets, "find_one_and_update", boom)
    try:
        with TestClient(app) as c:
            response = c.get("/api/clients")
            assert response.status_code == 503
            assert response.json()["detail"]["code"] == "RATE_LIMIT_UNAVAILABLE"
    finally:
        app.dependency_overrides.clear()


def test_oversized_request_body_is_rejected_with_413():
    oversized = b"{" + (b" " * (MAX_REQUEST_BODY_BYTES + 1)) + b"}"
    with TestClient(app) as c:
        response = c.post(
            "/api/clients",
            headers={"Content-Type": "application/json"},
            content=oversized,
        )
    assert response.status_code == 413
    assert response.json()["detail"]["code"] == "REQUEST_TOO_LARGE"


def test_search_terms_are_escaped_literals_and_query_length_is_bounded():
    db = _setup_db()
    _client_for_user(db, "u1")
    try:
        with TestClient(app) as c:
            r = c.post(
                "/api/clients",
                headers={"Idempotency-Key": "c-regex"},
                json={"client": {**CLIENT, "name": "Acme [Bracket] (Test)"}},
            )
            assert r.status_code == 200

            bracket = c.get("/api/clients", params={"q": "["})
            assert bracket.status_code == 200
            assert len(bracket.json()["items"]) == 1

            literal_dotstar = c.get("/api/clients", params={"q": ".*"})
            assert literal_dotstar.status_code == 200
            assert literal_dotstar.json()["items"] == []

            malformed_pattern = c.get("/api/clients", params={"q": "(?i"})
            assert malformed_pattern.status_code == 200
            assert malformed_pattern.json()["items"] == []

            for bad_q in ("\x00", "a\x00b", "a\nb"):
                rejected = c.get("/api/clients", params={"q": bad_q})
                assert rejected.status_code == 400
                assert rejected.json()["detail"]["code"] == "INVALID_SEARCH"

            too_long = c.get("/api/clients", params={"q": "a" * 101})
            assert too_long.status_code == 422

            quote = c.post(
                "/api/quotations",
                headers={"Idempotency-Key": "q-regex"},
                json={
                    "quotation": {
                        **QUOTE,
                        "client_snapshot": {
                            **QUOTE["client_snapshot"],
                            "name": "Quote [Literal]",
                        },
                    }
                },
            )
            assert quote.status_code == 200
            quoted_bracket = c.get("/api/quotations", params={"q": "["})
            assert quoted_bracket.status_code == 200
            assert len(quoted_bracket.json()["items"]) == 1
            quoted_dotstar = c.get("/api/quotations", params={"q": ".*"})
            assert quoted_dotstar.status_code == 200
            assert quoted_dotstar.json()["items"] == []
            quote_bad = c.get("/api/quotations", params={"q": "a\x00b"})
            assert quote_bad.status_code == 400
            assert quote_bad.json()["detail"]["code"] == "INVALID_SEARCH"
            quote_too_long = c.get("/api/quotations", params={"q": "a" * 121})
            assert quote_too_long.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_excessive_item_counts_are_rejected():
    db = _setup_db()
    _client_for_user(db, "u1")
    many_items = [
        {
            "description": f"Item {i}",
            "quantity": 1,
            "unit_rate": 1,
            "discount_percent": 0,
        }
        for i in range(101)
    ]
    try:
        with TestClient(app) as c:
            q = c.post(
                "/api/quotations",
                headers={"Idempotency-Key": "q-many"},
                json={"quotation": {**QUOTE, "items": many_items}},
            )
            assert q.status_code == 422

            inv = c.post(
                "/api/invoices",
                headers={"Idempotency-Key": "i-many"},
                json={
                    "invoice": {
                        **INVOICE,
                        "items": [
                            {
                                **INVOICE["items"][0],
                                "description": f"Item {i}",
                            }
                            for i in range(101)
                        ],
                        "tax_summary": None,
                        "computed_items": None,
                    }
                },
            )
            assert inv.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_invalid_quotation_financial_values_and_snapshot_lengths_rejected():
    db = _setup_db()
    _client_for_user(db, "u1")
    try:
        with TestClient(app) as c:
            def post_quote(key, **overrides):
                return c.post(
                    "/api/quotations",
                    headers={"Idempotency-Key": key},
                    json={"quotation": {**QUOTE, **overrides}},
                )

            assert post_quote(
                "q-qty",
                items=[{**QUOTE["items"][0], "quantity": 10_000_001}],
            ).status_code == 422
            assert post_quote(
                "q-rate",
                items=[{**QUOTE["items"][0], "unit_rate": 10_00_00_001}],
            ).status_code == 422
            assert post_quote(
                "q-disc",
                items=[{**QUOTE["items"][0], "discount_percent": 101}],
            ).status_code == 422
            assert post_quote(
                "q-desc",
                items=[{**QUOTE["items"][0], "description": "x" * 301}],
            ).status_code == 422
            assert post_quote(
                "q-snapshot",
                client_snapshot={
                    **QUOTE["client_snapshot"],
                    "name": "x" * 101,
                },
            ).status_code == 422
            assert post_quote(
                "q-extra",
                client_snapshot={
                    **QUOTE["client_snapshot"],
                    "unexpected": "value",
                },
            ).status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_invoice_payload_validation_and_server_side_financial_calculation():
    db = _setup_db()
    _client_for_user(db, "u1")
    try:
        with TestClient(app) as c:
            def post_invoice(key, **overrides):
                return c.post(
                    "/api/invoices",
                    headers={"Idempotency-Key": key},
                    json={"invoice": {**INVOICE, **overrides}},
                )

            assert post_invoice(
                "i-gst",
                items=[{**INVOICE["items"][0], "gst_rate_percent": 19}],
                tax_summary=None,
                computed_items=None,
            ).status_code == 422
            assert post_invoice(
                "i-rate",
                items=[{**INVOICE["items"][0], "unit_rate": 10_00_00_001}],
                tax_summary=None,
                computed_items=None,
            ).status_code == 422
            assert post_invoice(
                "i-nontax-gst",
                items=[
                    {
                        **INVOICE["items"][0],
                        "supply_treatment": "exempt",
                        "gst_rate_percent": 18,
                    }
                ],
                tax_summary=None,
                computed_items=None,
            ).status_code == 422
            mismatch = post_invoice("i-mismatch", tax_summary={"grandTotal": 999})
            assert mismatch.status_code == 422
            assert mismatch.json()["detail"]["code"] == "INVALID_FINANCIAL_DATA"
            computed_mismatch = post_invoice(
                "i-computed-mismatch",
                computed_items=[{"description": "Svc", "lineTotal": 999}],
            )
            assert computed_mismatch.status_code == 422
            assert computed_mismatch.json()["detail"]["code"] == "INVALID_FINANCIAL_DATA"

            assert post_invoice(
                "i-extra-supplier",
                supplier_snapshot={
                    **INVOICE["supplier_snapshot"],
                    "unexpected": "value",
                },
            ).status_code == 422
            assert post_invoice(
                "i-extra-summary",
                tax_summary={"grandTotal": 118, "unexpected": 1},
            ).status_code == 422
            assert post_invoice(
                "i-extra-computed",
                computed_items=[
                    {"description": "Svc", "lineTotal": 118, "unexpected": 1}
                ],
            ).status_code == 422

            # Valid request without client-supplied financial totals is
            # calculated and stored by the server.
            no_totals = deepcopy(INVOICE)
            no_totals.pop("tax_summary", None)
            no_totals.pop("computed_items", None)
            no_totals.pop("is_inter_state", None)
            r = c.post(
                "/api/invoices",
                headers={"Idempotency-Key": "i-server-calc"},
                json={"invoice": no_totals},
            )
            assert r.status_code == 200
            body = r.json()
            assert body["tax_summary"]["grandTotal"] == 118.0
            assert body["items"][0]["lineTotal"] == 118.0
            assert body["is_inter_state"] is False
    finally:
        app.dependency_overrides.clear()


def test_half_cent_rounding_matches_frontend_payloads():
    db = _setup_db()
    _client_for_user(db, "u1")
    try:
        with TestClient(app) as c:
            invoice_payload = deepcopy(INVOICE)
            invoice_payload["items"] = [
                {
                    "description": "Svc",
                    "hsn_sac": None,
                    "quantity": 1,
                    "unit_rate": 1.005,
                    "discount_percent": 0,
                    "supply_treatment": "taxable",
                    "gst_rate_percent": 18,
                }
            ]
            # Values produced by the frontend's Math.round(value*100)/100.
            invoice_payload["tax_summary"] = {
                "taxableTotal": 1.0,
                "totalCgst": 0.09,
                "totalSgst": 0.09,
                "totalIgst": 0.0,
                "totalTax": 0.18,
                "grandTotal": 1.18,
            }
            invoice_payload["computed_items"] = [
                {
                    "description": "Svc",
                    "hsnSac": None,
                    "quantity": 1,
                    "unitRate": 1.005,
                    "discountPercent": 0,
                    "supplyTreatment": "taxable",
                    "gstRatePercent": 18,
                    "taxableValue": 1.0,
                    "taxAmount": 0.18,
                    "cgst": 0.09,
                    "sgst": 0.09,
                    "igst": 0.0,
                    "lineTotal": 1.18,
                }
            ]
            inv = c.post(
                "/api/invoices",
                headers={"Idempotency-Key": "i-half-cent"},
                json={"invoice": invoice_payload},
            )
            assert inv.status_code == 200
            assert inv.json()["tax_summary"]["grandTotal"] == 1.18
            assert inv.json()["items"][0]["taxableValue"] == 1.0

            quote = c.post(
                "/api/quotations",
                headers={"Idempotency-Key": "q-half-cent"},
                json={
                    "quotation": {
                        **QUOTE,
                        "items": [
                            {
                                "description": "Svc",
                                "quantity": 1,
                                "unit_rate": 1.005,
                                "discount_percent": 0,
                            }
                        ],
                    }
                },
            )
            assert quote.status_code == 200
            assert quote.json()["grand_total"] == 1.0
    finally:
        app.dependency_overrides.clear()


def test_invoice_and_quotation_reject_cross_account_references():
    db = _setup_db()
    app.dependency_overrides[get_database] = lambda: db
    try:
        app.dependency_overrides[get_verified_user] = as_user("u2")
        with TestClient(app) as c:
            other_client = c.post(
                "/api/clients",
                headers={"Idempotency-Key": "u2-client"},
                json={"client": CLIENT},
            )
            assert other_client.status_code == 200
            other_client_id = other_client.json()["id"]
            other_quote = c.post(
                "/api/quotations",
                headers={"Idempotency-Key": "u2-quote"},
                json={"quotation": QUOTE},
            )
            assert other_quote.status_code == 200
            other_quote_id = other_quote.json()["id"]

            app.dependency_overrides[get_verified_user] = as_user("u1")
            quote = c.post(
                "/api/quotations",
                headers={"Idempotency-Key": "u1-quote"},
                json={"quotation": {**QUOTE, "client_id": other_client_id}},
            )
            assert quote.status_code == 400
            assert quote.json()["detail"]["code"] == "INVALID_CLIENT"

            inv_client = c.post(
                "/api/invoices",
                headers={"Idempotency-Key": "u1-inv-client"},
                json={"invoice": {**INVOICE, "client_id": other_client_id}},
            )
            assert inv_client.status_code == 400
            assert inv_client.json()["detail"]["code"] == "INVALID_CLIENT"

            inv_quote = c.post(
                "/api/invoices",
                headers={"Idempotency-Key": "u1-inv-quote"},
                json={"invoice": {**INVOICE, "source_quotation_id": other_quote_id}},
            )
            assert inv_quote.status_code == 400
            assert inv_quote.json()["detail"]["code"] == "INVALID_SOURCE_QUOTATION"

            # Same-account references remain valid.
            app.dependency_overrides[get_verified_user] = as_user("u2")
            own_inv = c.post(
                "/api/invoices",
                headers={"Idempotency-Key": "u2-inv"},
                json={
                    "invoice": {
                        **INVOICE,
                        "client_id": other_client_id,
                        "source_quotation_id": other_quote_id,
                    }
                },
            )
            assert own_inv.status_code == 200
    finally:
        app.dependency_overrides.clear()
