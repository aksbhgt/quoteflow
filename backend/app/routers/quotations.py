from __future__ import annotations

import math
from datetime import datetime, timezone
import re
from typing import Any, Literal

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.auth import require_active_account
from app.core.idempotency import ensure_matching_operation, ensure_same_fingerprint, mutation_fingerprint, replay_response
from app.core.rate_limit import authenticated_rate_limit, ip_rate_limit
from app.db.mongodb import get_database
from app.db.transactions import TransactionNotSupportedError, run_in_transaction

router = APIRouter(dependencies=[Depends(ip_rate_limit), Depends(authenticated_rate_limit)])


def _escaped_search_term(q: str | None) -> str | None:
    if not q:
        return None
    cleaned = q.strip()
    if not cleaned:
        return None
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_SEARCH",
                "message": "Search query contains invalid control characters.",
            },
        )
    return re.escape(cleaned)

QuotationStatus = Literal["draft", "sent", "accepted", "declined", "expired"]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_indexes(db: Any) -> None:
    db.quotations.create_index([("account_uid", 1), ("created_at", -1)])
    db.quotations.create_index([("account_uid", 1), ("quotation_number", 1)], unique=True)
    db.quotation_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)
    db.quotation_sequences.create_index([("account_uid", 1), ("year", 1)], unique=True)


def _round2(value: float) -> float:
    # Match the frontend's Math.round(value * 100) / 100 semantics for
    # nonnegative monetary values, including binary-float half-cent edges.
    scaled = value * 100
    if scaled >= 0:
        return math.floor(scaled + 0.5) / 100
    return math.ceil(scaled - 0.5) / 100


MAX_LINE_ITEMS = 100
MAX_QUANTITY = 10_000_000
MAX_UNIT_RATE = 10_00_00_000
MAX_DESCRIPTION_LENGTH = 300
MAX_NOTES_LENGTH = 1000


class QuotationItemPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    description: str = Field(min_length=1, max_length=MAX_DESCRIPTION_LENGTH)
    quantity: float = Field(gt=0, le=MAX_QUANTITY)
    unit_rate: float = Field(ge=0, le=MAX_UNIT_RATE)
    discount_percent: float = Field(default=0, ge=0, le=100)

    @field_validator("description")
    @classmethod
    def strip_desc(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Description is required.")
        return cleaned


class QuotationClientSnapshotPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    name: str = Field(min_length=1, max_length=100)
    business_name: str | None = Field(default=None, max_length=150)
    phone: str = Field(min_length=1, max_length=20)
    email: str | None = Field(default=None, max_length=254)
    billing_address: str | None = Field(default=None, max_length=500)
    gstin: str | None = Field(default=None, max_length=15)

    @field_validator("name", "phone")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Client snapshot name and phone are required.")
        return cleaned

    @field_validator("business_name", "email", "billing_address", "gstin")
    @classmethod
    def normalize_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class QuotationPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    client_id: str | None = Field(default=None, max_length=64)
    client_snapshot: QuotationClientSnapshotPayload | None = None
    items: list[QuotationItemPayload] = Field(min_length=1, max_length=MAX_LINE_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)
    discount_percent: float = Field(default=0, ge=0, le=100)

    @field_validator("client_id")
    @classmethod
    def normalize_client_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("notes")
    @classmethod
    def normalize_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class CreateQuotationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    quotation: QuotationPayload


class UpdateQuotationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    quotation: QuotationPayload


class UpdateQuotationStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    status: QuotationStatus


def _parse_object_id(value: str, message: str = "Quotation not found.") -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": message})
    return ObjectId(value)


def _require_idempotency_key(idempotency_key: str | None) -> str:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=400, detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key header is required."})
    return idempotency_key.strip()


def _tx(db: Any, fn):
    try:
        return run_in_transaction(db, fn)
    except TransactionNotSupportedError as e:
        raise HTTPException(status_code=503, detail={"code": "TRANSACTIONS_UNSUPPORTED", "message": str(e)}) from e


def _load_mutation(db: Any, uid: str, request_id: str, *, session=None) -> dict[str, Any] | None:
    return db.quotation_mutations.find_one({"account_uid": uid, "request_id": request_id}, session=session)


def _get_owned(db: Any, uid: str, quotation_id: str, *, session=None) -> dict[str, Any]:
    doc = db.quotations.find_one({"_id": _parse_object_id(quotation_id), "account_uid": uid}, session=session)
    if not doc:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Quotation not found."})
    return doc


def _compute_items(items: list[QuotationItemPayload]) -> list[dict[str, Any]]:
    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    result = []
    for index, item in enumerate(items):
        total = _round2(item.quantity * item.unit_rate * (1 - item.discount_percent / 100))
        result.append({"id": f"{now_ms}-{index}", "description": item.description, "quantity": item.quantity, "unit_rate": item.unit_rate, "discount_percent": item.discount_percent, "total": total})
    return result


def _compute_totals(items: list[dict[str, Any]], discount_percent: float) -> dict[str, float]:
    subtotal = _round2(sum(i["total"] for i in items))
    discount_amount = _round2(subtotal * discount_percent / 100)
    grand_total = _round2(subtotal - discount_amount)
    return {"subtotal": subtotal, "discount_amount": discount_amount, "grand_total": grand_total}


def _next_quotation_number(db: Any, uid: str, *, session=None) -> str:
    year = datetime.now(timezone.utc).year
    doc = db.quotation_sequences.find_one_and_update(
        {"account_uid": uid, "year": year},
        {"$inc": {"seq": 1}, "$setOnInsert": {"account_uid": uid, "year": year}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
        session=session,
    )
    return f"QTN-{year}-{str(doc['seq']).zfill(4)}"


def _doc_to_response(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "quotation_number": doc["quotation_number"],
        "status": doc["status"],
        "client_id": doc.get("client_id"),
        "client_snapshot": doc.get("client_snapshot"),
        "items": [
            {"id": i["id"], "description": i["description"], "quantity": i["quantity"], "unit_rate": i["unit_rate"], "discount_percent": i["discount_percent"], "total": i["total"]}
            for i in doc.get("items", [])
        ],
        "notes": doc.get("notes"),
        "subtotal": doc["subtotal"],
        "discount_percent": doc["discount_percent"],
        "discount_amount": doc["discount_amount"],
        "grand_total": doc["grand_total"],
        "version": doc["version"],
        "created_at": doc["created_at"].isoformat(),
        "updated_at": doc["updated_at"].isoformat(),
    }


def _assert_mutable(doc: dict[str, Any]) -> None:
    if doc.get("status") != "draft":
        raise HTTPException(status_code=409, detail={"code": "IMMUTABLE_QUOTATION", "message": f"Quotation has status '{doc.get('status')}' and cannot be edited or deleted."})


@router.get("/quotations")
def list_quotations(q: str | None = Query(default=None, max_length=120), status: QuotationStatus | None = Query(default=None), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    query: dict[str, Any] = {"account_uid": user["uid"]}
    if status:
        query["status"] = status
    term = _escaped_search_term(q)
    if term:
        query["$or"] = [{"quotation_number": {"$regex": term, "$options": "i"}}, {"client_snapshot.name": {"$regex": term, "$options": "i"}}, {"client_snapshot.business_name": {"$regex": term, "$options": "i"}}]
    docs = list(db.quotations.find(query).sort("created_at", -1))
    return {"items": [_doc_to_response(doc) for doc in docs]}


@router.post("/quotations")
def create_quotation(payload: CreateQuotationRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="create", payload=payload.quotation.model_dump(mode="json"))
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="create", fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="create", fingerprint=fingerprint)
        client_id = payload.quotation.client_id
        if client_id:
            if not ObjectId.is_valid(client_id) or not db.clients.find_one({"_id": ObjectId(client_id), "account_uid": uid}, {"_id": 1}, session=session):
                raise HTTPException(status_code=400, detail={"code": "INVALID_CLIENT", "message": "Selected client was not found."})
        items = _compute_items(payload.quotation.items)
        totals = _compute_totals(items, payload.quotation.discount_percent)
        now = _utc_now()
        quotation_number = _next_quotation_number(db, uid, session=session)
        snapshot = payload.quotation.client_snapshot.model_dump() if payload.quotation.client_snapshot else None
        doc = {"account_uid": uid, "quotation_number": quotation_number, "status": "draft", "client_id": client_id, "client_snapshot": snapshot, "items": items, "notes": payload.quotation.notes, "subtotal": totals["subtotal"], "discount_percent": payload.quotation.discount_percent, "discount_amount": totals["discount_amount"], "grand_total": totals["grand_total"], "version": 1, "created_at": now, "updated_at": now}
        result = db.quotations.insert_one(doc, session=session)
        doc["_id"] = result.inserted_id
        response = _doc_to_response(doc)
        db.quotation_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "create", "fingerprint": fingerprint, "resource_id": str(result.inserted_id), "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="create", fingerprint=fingerprint)


@router.get("/quotations/{quotation_id}")
def get_quotation(quotation_id: str, user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    return _doc_to_response(_get_owned(db, user["uid"], quotation_id))


@router.put("/quotations/{quotation_id}")
def update_quotation(quotation_id: str, payload: UpdateQuotationRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="update", resource_id=quotation_id, expected_version=payload.expected_version, payload=payload.quotation.model_dump(mode="json"))
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="update", resource_id=quotation_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="update", resource_id=quotation_id, fingerprint=fingerprint)
        current = _get_owned(db, uid, quotation_id, session=session)
        _assert_mutable(current)
        if current["version"] != payload.expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="update", resource_id=quotation_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The quotation version is stale."})
        client_id = payload.quotation.client_id
        if client_id:
            if not ObjectId.is_valid(client_id) or not db.clients.find_one({"_id": ObjectId(client_id), "account_uid": uid}, {"_id": 1}, session=session):
                raise HTTPException(status_code=400, detail={"code": "INVALID_CLIENT", "message": "Selected client was not found."})
        items = _compute_items(payload.quotation.items)
        totals = _compute_totals(items, payload.quotation.discount_percent)
        now = _utc_now()
        snapshot = payload.quotation.client_snapshot.model_dump() if payload.quotation.client_snapshot else None
        updated = db.quotations.find_one_and_update({"_id": current["_id"], "account_uid": uid, "version": payload.expected_version, "status": "draft"}, {"$set": {"client_id": client_id, "client_snapshot": snapshot, "items": items, "notes": payload.quotation.notes, "subtotal": totals["subtotal"], "discount_percent": payload.quotation.discount_percent, "discount_amount": totals["discount_amount"], "grand_total": totals["grand_total"], "updated_at": now}, "$inc": {"version": 1}}, return_document=ReturnDocument.AFTER, session=session)
        if not updated:
            latest = _get_owned(db, uid, quotation_id, session=session)
            _assert_mutable(latest)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The quotation version is stale."})
        response = _doc_to_response(updated)
        db.quotation_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "update", "resource_id": quotation_id, "fingerprint": fingerprint, "expected_version": payload.expected_version, "applied_version": response["version"], "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="update", resource_id=quotation_id, fingerprint=fingerprint)


@router.patch("/quotations/{quotation_id}/status")
def update_quotation_status(quotation_id: str, payload: UpdateQuotationStatusRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="status", resource_id=quotation_id, expected_version=payload.expected_version, payload={"status": payload.status})
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="status", resource_id=quotation_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="status", resource_id=quotation_id, fingerprint=fingerprint)
        current = _get_owned(db, uid, quotation_id, session=session)
        if current["version"] != payload.expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="status", resource_id=quotation_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The quotation version is stale."})
        allowed = {"draft": {"sent", "accepted", "declined", "expired"}, "sent": {"accepted", "declined", "expired"}, "accepted": set(), "declined": set(), "expired": set()}
        current_status = current.get("status")
        if payload.status == current_status:
            response = _doc_to_response(current)
            # Record no-op consistently for same key+same payload.
            now = _utc_now()
            db.quotation_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "status", "resource_id": quotation_id, "fingerprint": fingerprint, "expected_version": payload.expected_version, "applied_version": response["version"], "response": response, "created_at": now, "updated_at": now}, session=session)
            return response
        if payload.status not in allowed.get(current_status, set()):
            raise HTTPException(status_code=409, detail={"code": "INVALID_STATUS_TRANSITION", "message": f"Cannot change quotation status from '{current_status}' to '{payload.status}'."})
        now = _utc_now()
        updated = db.quotations.find_one_and_update({"_id": current["_id"], "account_uid": uid, "version": payload.expected_version}, {"$set": {"status": payload.status, "updated_at": now}, "$inc": {"version": 1}}, return_document=ReturnDocument.AFTER, session=session)
        if not updated:
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The quotation version is stale."})
        response = _doc_to_response(updated)
        db.quotation_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "status", "resource_id": quotation_id, "fingerprint": fingerprint, "expected_version": payload.expected_version, "applied_version": response["version"], "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="status", resource_id=quotation_id, fingerprint=fingerprint)


@router.delete("/quotations/{quotation_id}")
def delete_quotation(quotation_id: str, expected_version: int = Query(..., ge=1), idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="delete", resource_id=quotation_id, expected_version=expected_version)
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="delete", resource_id=quotation_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="delete", resource_id=quotation_id, fingerprint=fingerprint)
        current = db.quotations.find_one({"_id": _parse_object_id(quotation_id), "account_uid": uid}, session=session)
        if not current:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=quotation_id, fingerprint=fingerprint)
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Quotation not found."})
        _assert_mutable(current)
        if current["version"] != expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=quotation_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The quotation version is stale."})
        deleted = db.quotations.delete_one({"_id": current["_id"], "account_uid": uid, "version": expected_version, "status": "draft"}, session=session)
        if deleted.deleted_count == 0:
            latest = db.quotations.find_one({"_id": current["_id"], "account_uid": uid}, session=session)
            if latest:
                _assert_mutable(latest)
                raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The quotation version is stale."})
        response = {"deleted": True, "id": quotation_id}
        now = _utc_now()
        db.quotation_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "delete", "resource_id": quotation_id, "expected_version": expected_version, "fingerprint": fingerprint, "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="delete", resource_id=quotation_id, fingerprint=fingerprint)
