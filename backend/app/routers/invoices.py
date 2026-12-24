from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.auth import require_active_account
from app.core.idempotency import ensure_matching_operation, ensure_same_fingerprint, mutation_fingerprint, replay_response
from app.db.mongodb import get_database
from app.db.transactions import TransactionNotSupportedError, run_in_transaction

router = APIRouter()

InvoiceStatus = Literal["draft"]
DocumentType = Literal["tax_invoice", "bill_of_supply"]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_indexes(db: Any) -> None:
    db.invoices.create_index([("account_uid", 1), ("created_at", -1)])
    db.invoice_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)


def _require_idempotency_key(idempotency_key: str | None) -> str:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=400, detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key header is required."})
    return idempotency_key.strip()


def _parse_object_id(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Invoice not found."})
    return ObjectId(value)


def _tx(db: Any, fn):
    try:
        return run_in_transaction(db, fn)
    except TransactionNotSupportedError as e:
        raise HTTPException(status_code=503, detail={"code": "TRANSACTIONS_UNSUPPORTED", "message": str(e)}) from e


def _load_mutation(db: Any, uid: str, request_id: str, *, session=None) -> dict[str, Any] | None:
    return db.invoice_mutations.find_one({"account_uid": uid, "request_id": request_id}, session=session)


class InvoiceItemPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    description: str = Field(min_length=1, max_length=500)
    hsn_sac: str | None = Field(default=None, max_length=20)
    quantity: float = Field(gt=0)
    unit_rate: float = Field(ge=0)
    discount_percent: float = Field(default=0, ge=0, le=100)
    supply_treatment: Literal["taxable", "exempt", "nil_rated", "non_gst"] = "taxable"
    gst_rate_percent: float = Field(default=0, ge=0)

    @field_validator("description")
    @classmethod
    def strip_desc(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Description is required.")
        return cleaned

    @field_validator("hsn_sac")
    @classmethod
    def normalize_hsn(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class InvoicePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    document_type: DocumentType = "tax_invoice"
    client_id: str | None = None
    client_snapshot: dict[str, Any] | None = None
    supplier_snapshot: dict[str, Any]
    place_of_supply: str = Field(min_length=1, max_length=10)
    is_inter_state: bool = False
    items: list[InvoiceItemPayload] = Field(min_length=1)
    notes: str | None = Field(default=None, max_length=2000)
    terms: str | None = Field(default=None, max_length=2000)
    source_quotation_id: str | None = None
    tax_summary: dict[str, Any]
    computed_items: list[dict[str, Any]]

    @field_validator("client_id", "source_quotation_id")
    @classmethod
    def normalize_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("place_of_supply")
    @classmethod
    def strip_place(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Place of supply is required.")
        return cleaned

    @field_validator("notes", "terms")
    @classmethod
    def normalize_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("client_snapshot", "supplier_snapshot", "tax_summary")
    @classmethod
    def ensure_dict(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        if not isinstance(value, dict):
            raise ValueError("Must be an object.")
        return value

    @field_validator("computed_items")
    @classmethod
    def ensure_items(cls, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not value:
            raise ValueError("At least one item is required.")
        for item in value:
            if not isinstance(item, dict):
                raise ValueError("Items must be objects.")
        return value


class CreateInvoiceDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    invoice: InvoicePayload


class UpdateInvoiceDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    invoice: InvoicePayload


def _get_owned(db: Any, uid: str, invoice_id: str, *, session=None) -> dict[str, Any]:
    doc = db.invoices.find_one({"_id": _parse_object_id(invoice_id), "account_uid": uid}, session=session)
    if not doc:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Invoice not found."})
    return doc


def _doc_to_response(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "invoice_number": doc.get("invoice_number"),
        "financial_year": doc.get("financial_year"),
        "status": doc.get("status", "draft"),
        "document_type": doc["document_type"],
        "supplier_snapshot": doc["supplier_snapshot"],
        "client_id": doc.get("client_id"),
        "client_snapshot": doc.get("client_snapshot"),
        "place_of_supply": doc["place_of_supply"],
        "is_inter_state": doc.get("is_inter_state", False),
        "items": doc.get("items", []),
        "tax_summary": doc.get("tax_summary", {}),
        "notes": doc.get("notes"),
        "terms": doc.get("terms"),
        "source_quotation_id": doc.get("source_quotation_id"),
        "version": doc["version"],
        "created_at": doc["created_at"].isoformat(),
        "updated_at": doc["updated_at"].isoformat(),
        "finalized_at": doc.get("finalized_at"),
        "cancelled_at": doc.get("cancelled_at"),
    }


def _assert_draft(doc: dict[str, Any]) -> None:
    if doc.get("status") != "draft":
        raise HTTPException(status_code=409, detail={"code": "IMMUTABLE_INVOICE", "message": "Only draft invoices can be edited or deleted."})


@router.get("/invoices")
def list_invoices(user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    docs = list(db.invoices.find({"account_uid": user["uid"]}).sort("created_at", -1))
    return {"items": [_doc_to_response(doc) for doc in docs]}


@router.post("/invoices")
def create_invoice_draft(payload: CreateInvoiceDraftRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="create", payload=payload.invoice.model_dump(mode="json"))
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="create", fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="create", fingerprint=fingerprint)
        now = _utc_now()
        doc = {"account_uid": uid, "invoice_number": None, "financial_year": None, "status": "draft", "document_type": payload.invoice.document_type, "supplier_snapshot": payload.invoice.supplier_snapshot, "client_id": payload.invoice.client_id, "client_snapshot": payload.invoice.client_snapshot, "place_of_supply": payload.invoice.place_of_supply, "is_inter_state": payload.invoice.is_inter_state, "items": payload.invoice.computed_items, "tax_summary": payload.invoice.tax_summary, "notes": payload.invoice.notes, "terms": payload.invoice.terms, "source_quotation_id": payload.invoice.source_quotation_id, "version": 1, "created_at": now, "updated_at": now, "finalized_at": None, "cancelled_at": None}
        result = db.invoices.insert_one(doc, session=session)
        doc["_id"] = result.inserted_id
        response = _doc_to_response(doc)
        db.invoice_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "create", "fingerprint": fingerprint, "resource_id": str(result.inserted_id), "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="create", fingerprint=fingerprint)


@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: str, user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    return _doc_to_response(_get_owned(db, user["uid"], invoice_id))


@router.put("/invoices/{invoice_id}")
def update_invoice_draft(invoice_id: str, payload: UpdateInvoiceDraftRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="update", resource_id=invoice_id, expected_version=payload.expected_version, payload=payload.invoice.model_dump(mode="json"))
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="update", resource_id=invoice_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="update", resource_id=invoice_id, fingerprint=fingerprint)
        current = _get_owned(db, uid, invoice_id, session=session)
        _assert_draft(current)
        if current["version"] != payload.expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="update", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        now = _utc_now()
        updated = db.invoices.find_one_and_update({"_id": current["_id"], "account_uid": uid, "version": payload.expected_version, "status": "draft"}, {"$set": {"document_type": payload.invoice.document_type, "supplier_snapshot": payload.invoice.supplier_snapshot, "client_id": payload.invoice.client_id, "client_snapshot": payload.invoice.client_snapshot, "place_of_supply": payload.invoice.place_of_supply, "is_inter_state": payload.invoice.is_inter_state, "items": payload.invoice.computed_items, "tax_summary": payload.invoice.tax_summary, "notes": payload.invoice.notes, "terms": payload.invoice.terms, "source_quotation_id": payload.invoice.source_quotation_id, "updated_at": now}, "$inc": {"version": 1}}, return_document=ReturnDocument.AFTER, session=session)
        if not updated:
            latest = _get_owned(db, uid, invoice_id, session=session)
            _assert_draft(latest)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        response = _doc_to_response(updated)
        db.invoice_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "update", "resource_id": invoice_id, "fingerprint": fingerprint, "expected_version": payload.expected_version, "applied_version": response["version"], "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="update", resource_id=invoice_id, fingerprint=fingerprint)


@router.delete("/invoices/{invoice_id}")
def delete_invoice_draft(invoice_id: str, expected_version: int = Query(..., ge=1), idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="delete", resource_id=invoice_id, expected_version=expected_version)
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
        current = db.invoices.find_one({"_id": _parse_object_id(invoice_id), "account_uid": uid}, session=session)
        if not current:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Invoice not found."})
        _assert_draft(current)
        if current["version"] != expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        deleted = db.invoices.delete_one({"_id": current["_id"], "account_uid": uid, "version": expected_version, "status": "draft"}, session=session)
        if deleted.deleted_count == 0:
            latest = db.invoices.find_one({"_id": current["_id"], "account_uid": uid}, session=session)
            if latest:
                _assert_draft(latest)
                raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        response = {"deleted": True, "id": invoice_id}
        now = _utc_now()
        db.invoice_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "delete", "resource_id": invoice_id, "expected_version": expected_version, "fingerprint": fingerprint, "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
