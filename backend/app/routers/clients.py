from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any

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


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_indexes(db: Any) -> None:
    db.clients.create_index([("account_uid", 1), ("created_at", -1)])
    db.clients.create_index([("account_uid", 1), ("name", 1)])
    db.client_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)


class ClientPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)
    phone: str = Field(min_length=1, max_length=20)
    business_name: str | None = Field(default=None, max_length=150)
    email: str | None = Field(default=None, max_length=254)
    gstin: str | None = Field(default=None, max_length=15)
    billing_address: str | None = Field(default=None, max_length=500)

    @field_validator("name", "phone")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("business_name", "email", "gstin", "billing_address")
    @classmethod
    def normalize_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        return cleaned or None

    @field_validator("gstin")
    @classmethod
    def normalize_gstin(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        return cleaned or None


class CreateClientRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    client: ClientPayload


class UpdateClientRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    client: ClientPayload


def _client_doc(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "name": doc["name"],
        "phone": doc["phone"],
        "business_name": doc.get("business_name"),
        "email": doc.get("email"),
        "gstin": doc.get("gstin"),
        "billing_address": doc.get("billing_address"),
        "version": doc["version"],
        "created_at": doc["created_at"].isoformat(),
        "updated_at": doc["updated_at"].isoformat(),
    }


def _parse_object_id(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Client not found."})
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
    return db.client_mutations.find_one({"account_uid": uid, "request_id": request_id}, session=session)


def _get_owned_client(db: Any, uid: str, client_id: str, *, session=None) -> dict[str, Any]:
    doc = db.clients.find_one({"_id": _parse_object_id(client_id), "account_uid": uid}, session=session)
    if not doc:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Client not found."})
    return doc


@router.get("/clients")
def list_clients(
    q: str | None = Query(default=None, max_length=100),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    _ensure_indexes(db)
    query: dict[str, Any] = {"account_uid": user["uid"]}
    term = _escaped_search_term(q)
    if term:
        query["$or"] = [
            {"name": {"$regex": term, "$options": "i"}},
            {"phone": {"$regex": term, "$options": "i"}},
            {"business_name": {"$regex": term, "$options": "i"}},
            {"email": {"$regex": term, "$options": "i"}},
        ]
    docs = list(db.clients.find(query).sort("created_at", -1))
    return {"items": [_client_doc(doc) for doc in docs]}


@router.post("/clients")
def create_client(
    payload: CreateClientRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="create", payload=payload.client.model_dump(mode="json"))

    existing = _load_mutation(db, uid, request_id)
    if existing:
        resp = replay_response(existing, operation="create", fingerprint=fingerprint)
        # Never recreate if record exists but resource is missing.
        return resp

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return ("replay", replay_response(existing, operation="create", fingerprint=fingerprint))
        now = _utc_now()
        doc = {
            "account_uid": uid,
            "name": payload.client.name,
            "phone": payload.client.phone,
            "business_name": payload.client.business_name,
            "email": payload.client.email,
            "gstin": payload.client.gstin,
            "billing_address": payload.client.billing_address,
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }
        result = db.clients.insert_one(doc, session=session)
        doc["_id"] = result.inserted_id
        response = _client_doc(doc)
        db.client_mutations.insert_one({
            "account_uid": uid,
            "request_id": request_id,
            "operation": "create",
            "fingerprint": fingerprint,
            "resource_id": str(result.inserted_id),
            "response": response,
            "created_at": now,
            "updated_at": now,
        }, session=session)
        return ("ok", response)

    try:
        _, response = _tx(db, work)
        return response
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="create", fingerprint=fingerprint)


@router.get("/clients/{client_id}")
def get_client(client_id: str, user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    return _client_doc(_get_owned_client(db, user["uid"], client_id))


@router.put("/clients/{client_id}")
def update_client(
    client_id: str,
    payload: UpdateClientRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="update", resource_id=client_id, expected_version=payload.expected_version, payload=payload.client.model_dump(mode="json"))

    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="update", resource_id=client_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="update", resource_id=client_id, fingerprint=fingerprint)
        current = _get_owned_client(db, uid, client_id, session=session)
        if current["version"] != payload.expected_version:
            # If already applied by same fingerprint (lost response case), replay stored response.
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="update", resource_id=client_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The client version is stale."})
        now = _utc_now()
        updated = db.clients.find_one_and_update(
            {"_id": current["_id"], "account_uid": uid, "version": payload.expected_version},
            {"$set": {
                "name": payload.client.name,
                "phone": payload.client.phone,
                "business_name": payload.client.business_name,
                "email": payload.client.email,
                "gstin": payload.client.gstin,
                "billing_address": payload.client.billing_address,
                "updated_at": now,
            }, "$inc": {"version": 1}},
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated:
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The client version is stale."})
        response = _client_doc(updated)
        db.client_mutations.insert_one({
            "account_uid": uid,
            "request_id": request_id,
            "operation": "update",
            "resource_id": client_id,
            "fingerprint": fingerprint,
            "expected_version": payload.expected_version,
            "applied_version": response["version"],
            "response": response,
            "created_at": now,
            "updated_at": now,
        }, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="update", resource_id=client_id, fingerprint=fingerprint)


@router.delete("/clients/{client_id}")
def delete_client(
    client_id: str,
    expected_version: int = Query(..., ge=1),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="delete", resource_id=client_id, expected_version=expected_version)

    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="delete", resource_id=client_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="delete", resource_id=client_id, fingerprint=fingerprint)
        current = db.clients.find_one({"_id": _parse_object_id(client_id), "account_uid": uid}, session=session)
        if not current:
            # If a same-fingerprint delete record was committed, replay; else 404.
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=client_id, fingerprint=fingerprint)
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Client not found."})
        if current["version"] != expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=client_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The client version is stale."})

        # Preserve historical quotations/invoices and their customer snapshots.
        # Only remove the dangling client link so documents stay readable and
        # drafts remain editable without recreating or cascading financial data.
        for collection in (db.quotations, db.invoices):
            refs = list(
                collection.find(
                    {"account_uid": uid, "client_id": client_id},
                    session=session,
                )
            )
            for ref in refs:
                collection.update_one(
                    {
                        "_id": ref["_id"],
                        "account_uid": uid,
                        "client_id": client_id,
                    },
                    {"$set": {"client_id": None}},
                    session=session,
                )

        deleted = db.clients.delete_one({"_id": current["_id"], "account_uid": uid, "version": expected_version}, session=session)
        if deleted.deleted_count == 0:
            still = db.clients.find_one({"_id": current["_id"], "account_uid": uid}, session=session)
            if still:
                raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The client version is stale."})

        response = {"deleted": True, "id": client_id}
        now = _utc_now()
        db.client_mutations.insert_one({
            "account_uid": uid,
            "request_id": request_id,
            "operation": "delete",
            "resource_id": client_id,
            "expected_version": expected_version,
            "fingerprint": fingerprint,
            "response": response,
            "created_at": now,
            "updated_at": now,
        }, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="delete", resource_id=client_id, fingerprint=fingerprint)
