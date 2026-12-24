from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.auth import require_active_account, require_bootstrap_eligible_account
from app.core.idempotency import ensure_matching_operation, ensure_same_fingerprint, mutation_fingerprint, replay_response
from app.db.mongodb import get_database
from app.db.transactions import TransactionNotSupportedError, run_in_transaction

router = APIRouter()

RegistrationStatus = Literal["regular", "composition", "unregistered"]


class BusinessProfilePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    owner_name: str = Field(min_length=1, max_length=120)
    business_name: str = Field(min_length=1, max_length=160)
    registration_status: RegistrationStatus
    gstin: str | None = Field(default=None, max_length=15)
    address: str = Field(min_length=1, max_length=500)
    state_code: str = Field(min_length=2, max_length=2)

    @field_validator("owner_name", "business_name", "address", "state_code")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("gstin")
    @classmethod
    def normalize_gstin(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        return cleaned or None

    @field_validator("state_code")
    @classmethod
    def validate_state_code(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) != 2 or not cleaned.isdigit():
            raise ValueError("State code must be a 2-digit code.")
        return cleaned


class BootstrapRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile: BusinessProfilePayload


class UpdateBusinessProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    profile: BusinessProfilePayload


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _tx(db: Any, fn):
    try:
        return run_in_transaction(db, fn)
    except TransactionNotSupportedError as e:
        raise HTTPException(status_code=503, detail={"code": "TRANSACTIONS_UNSUPPORTED", "message": str(e)}) from e


def _profile_doc_to_response(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(doc.get("_id", "")),
        "owner_name": doc["owner_name"],
        "business_name": doc["business_name"],
        "registration_status": doc["registration_status"],
        "gstin": doc.get("gstin"),
        "address": doc["address"],
        "state_code": doc["state_code"],
        "version": doc["version"],
    }


def _ensure_account_indexes(db: Any) -> None:
    db.bootstrap_requests.create_index([("firebase_uid", 1), ("request_id", 1)], unique=True)
    db.profile_update_requests.create_index([("firebase_uid", 1), ("request_id", 1)], unique=True)


def _find_profile_by_uid(db: Any, uid: str, *, session=None) -> dict[str, Any] | None:
    return db.business_profiles.find_one({"account_uid": uid}, session=session)


@router.get("/business-profile")
def get_business_profile(
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any] | None:
    profile = _find_profile_by_uid(db, user["uid"])
    if not profile:
        return None
    return _profile_doc_to_response(profile)


@router.post("/account/bootstrap")
def bootstrap_account(
    payload: BootstrapRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_bootstrap_eligible_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=400, detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key header is required."})

    request_id = idempotency_key.strip()
    uid = user["uid"]
    _ensure_account_indexes(db)
    fingerprint = mutation_fingerprint(operation="bootstrap", payload=payload.profile.model_dump(mode="json"))

    existing_request = db.bootstrap_requests.find_one({"firebase_uid": uid, "request_id": request_id})
    if existing_request:
        return replay_response(existing_request, operation="bootstrap", fingerprint=fingerprint)

    def work(session):
        existing_request = db.bootstrap_requests.find_one({"firebase_uid": uid, "request_id": request_id}, session=session)
        if existing_request:
            return replay_response(existing_request, operation="bootstrap", fingerprint=fingerprint)

        account = db.accounts.find_one({"firebase_uid": uid}, session=session)
        now = _utc_now()
        if account:
            if account.get("status") != "active":
                raise HTTPException(status_code=403, detail={"code": "ACCOUNT_CLOSED", "message": "Account is closed."})
            db.accounts.update_one({"firebase_uid": uid}, {"$set": {"updated_at": now}}, session=session)
        else:
            db.accounts.insert_one({"firebase_uid": uid, "status": "active", "created_at": now, "updated_at": now}, session=session)
            account = db.accounts.find_one({"firebase_uid": uid}, session=session)
            if not account:
                raise HTTPException(status_code=500, detail={"code": "ACCOUNT_CREATE_FAILED", "message": "Account could not be created."})
            if account.get("status") != "active":
                raise HTTPException(status_code=403, detail={"code": "ACCOUNT_CLOSED", "message": "Account is closed."})

        existing_profile = _find_profile_by_uid(db, uid, session=session)
        if existing_profile:
            response = {
                "business_account_id": str(account["_id"]),
                "business_profile_id": str(existing_profile["_id"]),
                "status": "active",
                "existing": True,
            }
        else:
            profile_doc = {
                "account_uid": uid,
                "owner_name": payload.profile.owner_name,
                "business_name": payload.profile.business_name,
                "registration_status": payload.profile.registration_status,
                "gstin": payload.profile.gstin,
                "address": payload.profile.address,
                "state_code": payload.profile.state_code,
                "version": 1,
                "created_at": now,
                "updated_at": now,
            }
            result = db.business_profiles.insert_one(profile_doc, session=session)
            response = {
                "business_account_id": str(account["_id"]),
                "business_profile_id": str(result.inserted_id),
                "status": "active",
                "existing": False,
            }

        # Persist the exact original bootstrap response.
        db.bootstrap_requests.insert_one({
            "firebase_uid": uid,
            "request_id": request_id,
            "operation": "bootstrap",
            "fingerprint": fingerprint,
            "account_id": response["business_account_id"],
            "business_profile_id": response["business_profile_id"],
            "response": response,
            "created_at": now,
            "updated_at": now,
        }, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing_request = db.bootstrap_requests.find_one({"firebase_uid": uid, "request_id": request_id})
        if existing_request:
            return replay_response(existing_request, operation="bootstrap", fingerprint=fingerprint)
        # No request record for this key. A concurrent request may have created the profile.
        # Without a committed request record we cannot safely attribute the existing profile
        # to this key+fingerprint, so do not claim success for a different payload.
        existing_profile = _find_profile_by_uid(db, uid)
        if existing_profile:
            raise HTTPException(status_code=409, detail={"code": "BOOTSTRAP_CONFLICT", "message": "A concurrent bootstrap request conflicted. Retry with a new idempotency key."})
        raise


@router.put("/business-profile")
def update_business_profile(
    payload: UpdateBusinessProfileRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=400, detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key header is required."})

    uid = user["uid"]
    _ensure_account_indexes(db)
    request_id = idempotency_key.strip()
    fingerprint = mutation_fingerprint(operation="update_profile", resource_id=uid, expected_version=payload.expected_version, payload=payload.profile.model_dump(mode="json"))

    existing_request = db.profile_update_requests.find_one({"firebase_uid": uid, "request_id": request_id})
    if existing_request:
        return replay_response(existing_request, operation="update_profile", resource_id=uid, fingerprint=fingerprint)

    def work(session):
        existing_request = db.profile_update_requests.find_one({"firebase_uid": uid, "request_id": request_id}, session=session)
        if existing_request:
            return replay_response(existing_request, operation="update_profile", resource_id=uid, fingerprint=fingerprint)
        current = _find_profile_by_uid(db, uid, session=session)
        if not current:
            raise HTTPException(status_code=404, detail={"code": "PROFILE_NOT_FOUND", "message": "Business profile not found."})
        if current["version"] != payload.expected_version:
            latest = db.profile_update_requests.find_one({"firebase_uid": uid, "request_id": request_id}, session=session)
            if latest:
                return replay_response(latest, operation="update_profile", resource_id=uid, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The business profile version is stale."})
        now = _utc_now()
        updated = db.business_profiles.find_one_and_update(
            {"account_uid": uid, "version": payload.expected_version},
            {"$set": {"owner_name": payload.profile.owner_name, "business_name": payload.profile.business_name, "registration_status": payload.profile.registration_status, "gstin": payload.profile.gstin, "address": payload.profile.address, "state_code": payload.profile.state_code, "updated_at": now}, "$inc": {"version": 1}},
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated:
            latest = _find_profile_by_uid(db, uid, session=session)
            if not latest:
                raise HTTPException(status_code=404, detail={"code": "PROFILE_NOT_FOUND", "message": "Business profile not found."})
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The business profile version is stale."})
        response = _profile_doc_to_response(updated)
        db.profile_update_requests.insert_one({
            "firebase_uid": uid,
            "request_id": request_id,
            "operation": "update_profile",
            "resource_id": uid,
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
        existing_request = db.profile_update_requests.find_one({"firebase_uid": uid, "request_id": request_id})
        if not existing_request:
            raise
        return replay_response(existing_request, operation="update_profile", resource_id=uid, fingerprint=fingerprint)
