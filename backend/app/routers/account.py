from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
import logging
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.auth import get_verified_user, get_verified_user_for_account_deletion, require_active_account, require_bootstrap_eligible_account
from app.core.idempotency import ensure_matching_operation, ensure_same_fingerprint, mutation_fingerprint, replay_response
from app.core.rate_limit import account_deletion_rate_limit, authenticated_rate_limit, ip_rate_limit
from app.db.mongodb import get_database
from app.db.transactions import TransactionNotSupportedError, run_in_transaction

router = APIRouter()
logger = logging.getLogger(__name__)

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


class DeleteAccountRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: Literal["DELETE"]


class DeleteAccountResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["deleted"]
    account_closed: bool
    firebase_disabled: bool
    refresh_tokens_revoked: bool


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _tx(db: Any, fn):
    try:
        return run_in_transaction(db, fn)
    except TransactionNotSupportedError as e:
        raise HTTPException(status_code=503, detail={"code": "TRANSACTIONS_UNSUPPORTED", "message": str(e)}) from e


def _is_profile_anonymized(profile: dict[str, Any]) -> bool:
    """Recognize the non-personal placeholder written on account closure."""
    return (
        profile.get("owner_name") == "Deleted Account"
        and profile.get("business_name") == "Deleted Account"
        and profile.get("registration_status") == "unregistered"
        and profile.get("gstin") is None
        and profile.get("address") == "Deleted"
        and profile.get("state_code") == "00"
        and profile.get("deleted_at") is not None
    )


def _close_account_state(db: Any, uid: str, now: datetime, *, session: Any) -> None:
    """Idempotently close the account row and anonymize the business profile.

    All writes use the caller's transaction session. Financial/statutory records
    and financial mutation/audit records are never touched.
    """
    account = db.accounts.find_one({"firebase_uid": uid}, session=session)
    closed_fields = {
        "status": "closed",
        "created_at": now,
        "closed_at": now,
        "updated_at": now,
        "deletion_requested_at": now,
    }
    if not account:
        # Persist a closed placeholder so bootstrap cannot create an active
        # account for a UID whose deletion was already committed.
        try:
            db.accounts.insert_one({"firebase_uid": uid, **closed_fields}, session=session)
        except DuplicateKeyError:
            # Another writer inserted this UID after our transaction snapshot;
            # read the latest committed row (outside the snapshot) before closing it.
            account = db.accounts.find_one({"firebase_uid": uid})
            if account and account.get("status") != "closed":
                db.accounts.update_one(
                    {"firebase_uid": uid},
                    {"$set": {
                        "status": "closed",
                        "closed_at": account.get("closed_at") or now,
                        "updated_at": now,
                        "deletion_requested_at": now,
                    }},
                    session=session,
                )
    elif account.get("status") != "closed":
        db.accounts.update_one(
            {"firebase_uid": uid},
            {"$set": {
                "status": "closed",
                "closed_at": account.get("closed_at") or now,
                "updated_at": now,
                "deletion_requested_at": now,
            }},
            session=session,
        )

    profile = _find_profile_by_uid(db, uid, session=session)
    if profile and not _is_profile_anonymized(profile):
        db.business_profiles.update_one(
            {"account_uid": uid},
            {"$set": {
                "owner_name": "Deleted Account",
                "business_name": "Deleted Account",
                "registration_status": "unregistered",
                "gstin": None,
                "address": "Deleted",
                "state_code": "00",
                "deleted_at": profile.get("deleted_at") or now,
                "updated_at": now,
            }, "$inc": {"version": 1}},
            session=session,
        )

    # Remove local bootstrap/profile mutation request records containing no financial/audit value.
    db.bootstrap_requests.delete_many({"firebase_uid": uid}, session=session)
    db.profile_update_requests.delete_many({"firebase_uid": uid}, session=session)


def _ensure_mongo_closure(db: Any, uid: str) -> None:
    """Re-verify durable Mongo closure inside a transaction before Firebase replay."""
    def work(session):
        _close_account_state(db, uid, _utc_now(), session=session)
        return True

    _tx(db, work)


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
    db.account_delete_requests.create_index([("firebase_uid", 1), ("request_id", 1)], unique=True)


def _find_profile_by_uid(db: Any, uid: str, *, session=None) -> dict[str, Any] | None:
    return db.business_profiles.find_one({"account_uid": uid}, session=session)


def _account_deletion_response(*, account_closed: bool, firebase_disabled: bool, refresh_tokens_revoked: bool) -> dict[str, Any]:
    return {
        "status": "deleted",
        "account_closed": account_closed,
        "firebase_disabled": firebase_disabled,
        "refresh_tokens_revoked": refresh_tokens_revoked,
    }


def _disable_and_revoke_firebase_user(uid: str) -> tuple[bool, bool]:
    """Disable user then revoke refresh tokens.

    Both operations are retried-safe/idempotent at API level (calling again is safe).
    Returns (firebase_disabled, refresh_tokens_revoked) on success.
    """
    from app.core.firebase import disable_firebase_user, revoke_firebase_refresh_tokens

    try:
        disable_firebase_user(uid)
    except Exception:
        logger.exception("Account deletion: failed to disable Firebase user")
        raise HTTPException(
            status_code=503,
            detail={"code": "ACCOUNT_DELETE_FIREBASE_DISABLE_FAILED", "message": "Account was closed, but disabling the sign-in account failed. Please retry."},
        )

    try:
        revoke_firebase_refresh_tokens(uid)
    except Exception:
        logger.exception("Account deletion: failed to revoke Firebase refresh tokens")
        raise HTTPException(
            status_code=503,
            detail={"code": "ACCOUNT_DELETE_TOKEN_REVOKE_FAILED", "message": "Account was closed and sign-in was disabled, but revoking active sessions failed. Please retry."},
        )

    return True, True


def _record_firebase_completion(db: Any, uid: str, request_id: str, response: dict[str, Any]) -> None:
    """Best-effort persistence of completed Firebase side effects for retry-safe replay."""
    try:
        db.account_delete_requests.update_one(
            {"firebase_uid": uid, "request_id": request_id},
            {"$set": {"response": response, "updated_at": _utc_now()}},
        )
    except Exception:
        # Firebase disable/revoke already succeeded; a failed bookkeeping update only
        # means a later retry may repeat those idempotent Firebase calls.
        logger.exception("Account deletion: failed to record Firebase completion")


@router.get("/business-profile", dependencies=[Depends(ip_rate_limit), Depends(authenticated_rate_limit)])
def get_business_profile(
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any] | None:
    profile = _find_profile_by_uid(db, user["uid"])
    if not profile:
        return None
    return _profile_doc_to_response(profile)


@router.post("/account/bootstrap", dependencies=[Depends(ip_rate_limit), Depends(authenticated_rate_limit)])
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
            # A closed placeholder profile proves this UID was already closed;
            # never create an active account for it.
            closed_profile = _find_profile_by_uid(db, uid, session=session)
            if closed_profile and _is_profile_anonymized(closed_profile):
                raise HTTPException(status_code=403, detail={"code": "ACCOUNT_CLOSED", "message": "Account is closed."})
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



@router.post("/account/delete", response_model=DeleteAccountResponse, dependencies=[Depends(ip_rate_limit), Depends(account_deletion_rate_limit)])
def delete_account(
    payload: DeleteAccountRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(get_verified_user_for_account_deletion),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Close an account and disable Firebase access.

    Safety rules:
    - explicit confirmation required
    - no financial records deleted
    - idempotent (safe to retry)
    - Mongo account closure is persisted before Firebase disable/revoke
    - closed accounts can never be reactivated by bootstrap
    """
    if payload.confirm != "DELETE":
        raise HTTPException(status_code=400, detail={"code": "DELETE_CONFIRMATION_REQUIRED", "message": "Explicit DELETE confirmation is required."})
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=400, detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key header is required."})

    uid = user["uid"]
    request_id = idempotency_key.strip()
    _ensure_account_indexes(db)
    fingerprint = mutation_fingerprint(operation="delete_account", resource_id=uid, payload={"confirm": "DELETE"})

    existing_request = db.account_delete_requests.find_one({"firebase_uid": uid, "request_id": request_id})
    if user.get("_token_revoked") and not existing_request:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "TOKEN_REVOKED",
                "message": "The authentication token has been revoked.",
            },
        )
    if existing_request:
        existing = replay_response(existing_request, operation="delete_account", resource_id=uid, fingerprint=fingerprint)
        # Retry-safe: re-verify durable Mongo closure before repeating Firebase
        # side effects, so a re-created active account can never be replayed as closed.
        if not existing.get("firebase_disabled") or not existing.get("refresh_tokens_revoked"):
            _ensure_mongo_closure(db, uid)
            disabled, revoked = _disable_and_revoke_firebase_user(uid)
            response = _account_deletion_response(account_closed=True, firebase_disabled=disabled, refresh_tokens_revoked=revoked)
            _record_firebase_completion(db, uid, request_id, response)
            return response
        return existing

    def work(session):
        existing_request = db.account_delete_requests.find_one({"firebase_uid": uid, "request_id": request_id}, session=session)
        if existing_request:
            return replay_response(existing_request, operation="delete_account", resource_id=uid, fingerprint=fingerprint)

        now = _utc_now()
        # Close account and anonymize profile (idempotent). Never delete financial records.
        _close_account_state(db, uid, now, session=session)

        response = _account_deletion_response(account_closed=True, firebase_disabled=False, refresh_tokens_revoked=False)
        db.account_delete_requests.insert_one({
            "firebase_uid": uid,
            "request_id": request_id,
            "operation": "delete_account",
            "resource_id": uid,
            "fingerprint": fingerprint,
            "response": response,
            "created_at": now,
            "updated_at": now,
        }, session=session)
        return response

    try:
        response = _tx(db, work)
    except DuplicateKeyError:
        existing_request = db.account_delete_requests.find_one({"firebase_uid": uid, "request_id": request_id})
        if not existing_request:
            raise
        response = replay_response(existing_request, operation="delete_account", resource_id=uid, fingerprint=fingerprint)

    # Perform Firebase disable/revoke after durable Mongo closure.
    if not response.get("firebase_disabled") or not response.get("refresh_tokens_revoked"):
        disabled, revoked = _disable_and_revoke_firebase_user(uid)
        response = _account_deletion_response(account_closed=True, firebase_disabled=disabled, refresh_tokens_revoked=revoked)
        _record_firebase_completion(db, uid, request_id, response)
    return response


@router.put("/business-profile", dependencies=[Depends(ip_rate_limit), Depends(authenticated_rate_limit)])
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
