from __future__ import annotations

from typing import Any

from fastapi import Depends, Header, HTTPException
from firebase_admin import auth as firebase_auth

from app.db.mongodb import get_database


def _verify_bearer_token(
    authorization: str | None,
    *,
    allow_disabled_user: bool = False,
    allow_revoked_for_replay: bool = False,
) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail={"code": "UNAUTHENTICATED", "message": "Missing bearer token."},
        )

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(
            status_code=401,
            detail={"code": "UNAUTHENTICATED", "message": "Missing bearer token."},
        )

    token_revoked = False
    try:
        decoded = firebase_auth.verify_id_token(token, check_revoked=True)
    except firebase_auth.RevokedIdTokenError:
        if not allow_revoked_for_replay:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "TOKEN_REVOKED",
                    "message": "The authentication token has been revoked.",
                },
            ) from None
        # Still verify signature, expiry, issuer and claims; only skip the
        # revocation check so callers can restrict this to an existing
        # idempotent deletion replay.
        try:
            decoded = firebase_auth.verify_id_token(token, check_revoked=False)
        except firebase_auth.RevokedIdTokenError:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "TOKEN_REVOKED",
                    "message": "The authentication token has been revoked.",
                },
            ) from None
        except firebase_auth.ExpiredIdTokenError:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "TOKEN_EXPIRED",
                    "message": "The authentication token has expired.",
                },
            ) from None
        except firebase_auth.InvalidIdTokenError:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_TOKEN",
                    "message": "The authentication token is invalid.",
                },
            ) from None
        except Exception:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_TOKEN",
                    "message": "The authentication token is invalid.",
                },
            ) from None
        token_revoked = True
    except firebase_auth.ExpiredIdTokenError:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "TOKEN_EXPIRED",
                "message": "The authentication token has expired.",
            },
        ) from None
    except firebase_auth.InvalidIdTokenError:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "INVALID_TOKEN",
                "message": "The authentication token is invalid.",
            },
        ) from None
    except Exception:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "INVALID_TOKEN",
                "message": "The authentication token is invalid.",
            },
        ) from None

    if not decoded.get("email_verified"):
        raise HTTPException(
            status_code=401,
            detail={
                "code": "EMAIL_NOT_VERIFIED",
                "message": "Email verification is required.",
            },
        )

    uid = decoded.get("uid")
    if not isinstance(uid, str) or not uid:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "INVALID_TOKEN",
                "message": "The authentication token is invalid.",
            },
        )

    if not allow_disabled_user:
        try:
            user_record = firebase_auth.get_user(uid)
        except firebase_auth.UserNotFoundError:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_TOKEN",
                    "message": "The authenticated user was not found.",
                },
            ) from None
        except Exception:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_TOKEN",
                    "message": "The authenticated user could not be validated.",
                },
            ) from None

        if getattr(user_record, "disabled", False):
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "USER_DISABLED",
                    "message": "The authenticated user is disabled.",
                },
            )

    result: dict[str, Any] = {"uid": uid, "email": decoded.get("email")}
    if token_revoked:
        result["_token_revoked"] = True
    return result


def get_verified_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    return _verify_bearer_token(authorization)


def get_verified_user_for_account_deletion(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    """Verify bearer token for account deletion.

    Unlike normal auth, this allows an already-disabled Firebase user record so a
    partial deletion (Mongo closed + Firebase disabled, revoke retry pending) can be
    retried idempotently. A revoked token is decoded only so the route can allow
    replay of an existing matching deletion request; it never authorizes new
    requests. Expired/invalid tokens are still rejected.
    """
    return _verify_bearer_token(
        authorization,
        allow_disabled_user=True,
        allow_revoked_for_replay=True,
    )


def require_active_account(
    user: dict[str, Any] = Depends(get_verified_user),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    account = db.accounts.find_one({"firebase_uid": user["uid"]})
    if not account:
        raise HTTPException(
            status_code=403,
            detail={"code": "ACCOUNT_NOT_FOUND", "message": "Account is not provisioned."},
        )
    if account.get("status") != "active":
        raise HTTPException(
            status_code=403,
            detail={"code": "ACCOUNT_CLOSED", "message": "Account is closed."},
        )
    return user


def require_bootstrap_eligible_account(
    user: dict[str, Any] = Depends(get_verified_user),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    account = db.accounts.find_one({"firebase_uid": user["uid"]})
    if account and account.get("status") != "active":
        raise HTTPException(
            status_code=403,
            detail={"code": "ACCOUNT_CLOSED", "message": "Account is closed."},
        )
    return user
