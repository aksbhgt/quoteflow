from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import logging
from typing import Any

from fastapi import Depends, HTTPException, Request
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.auth import (
    get_verified_user,
    get_verified_user_for_account_deletion,
)
from app.core.config import (
    RATE_LIMIT_AUTHENTICATED_MAX_REQUESTS,
    RATE_LIMIT_CLIENT_IP_HEADER,
    RATE_LIMIT_UNAUTHENTICATED_MAX_REQUESTS,
    RATE_LIMIT_WINDOW_SECONDS,
)
from app.db.mongodb import get_database

logger = logging.getLogger("quoteflow.rate_limit")

# Module-level copies make limits configurable at import time and easy to
# override in tests. Production values come from environment configuration.
AUTHENTICATED_MAX_REQUESTS = RATE_LIMIT_AUTHENTICATED_MAX_REQUESTS
UNAUTHENTICATED_MAX_REQUESTS = RATE_LIMIT_UNAUTHENTICATED_MAX_REQUESTS
WINDOW_SECONDS = RATE_LIMIT_WINDOW_SECONDS
CLIENT_IP_HEADER = RATE_LIMIT_CLIENT_IP_HEADER


def _client_identifier(request: Request) -> str:
    if CLIENT_IP_HEADER:
        forwarded = request.headers.get(CLIENT_IP_HEADER, "")
        if forwarded.strip():
            return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _bucket_key(scope: str, identifier: str, window_start: int) -> str:
    raw = f"{scope}:{identifier}:{window_start}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _retry_after_seconds(now: datetime, window_seconds: int) -> int:
    remainder = int(now.timestamp()) % window_seconds
    return max(1, window_seconds - remainder)


def enforce_rate_limit(
    db: Any,
    *,
    scope: str,
    identifier: str,
    max_requests: int,
    window_seconds: int,
) -> None:
    """Shared fixed-window limiter backed by MongoDB.

    Uses an atomic upsert/increment on the configured database so all Render
    instances share the same counters. TTL indexes clean up expired buckets.
    Storage failures fail closed with 503 instead of silently disabling limits.
    """
    now = datetime.now(timezone.utc)
    window_start = int(now.timestamp()) // window_seconds
    bucket_id = _bucket_key(scope, identifier, window_start)
    expires_at = now + timedelta(seconds=window_seconds * 2)

    collection = getattr(db, "rate_limit_buckets", None)
    if collection is None:
        logger.error("Rate-limit collection is unavailable")
        raise HTTPException(
            status_code=503,
            detail={
                "code": "RATE_LIMIT_UNAVAILABLE",
                "message": "Request protection is temporarily unavailable. Please try again.",
            },
        )

    doc = None
    for attempt in range(2):
        try:
            doc = collection.find_one_and_update(
                {"_id": bucket_id},
                {
                    "$inc": {"count": 1},
                    "$setOnInsert": {"expires_at": expires_at},
                },
                upsert=True,
                return_document=ReturnDocument.AFTER,
            )
            break
        except DuplicateKeyError:
            # Concurrent first-write upsert race: retry the atomic increment.
            if attempt == 1:
                logger.exception("Rate-limit bucket initialization race failed")
                doc = None
        except Exception:
            logger.exception("Rate-limit storage operation failed")
            raise HTTPException(
                status_code=503,
                detail={
                    "code": "RATE_LIMIT_UNAVAILABLE",
                    "message": "Request protection is temporarily unavailable. Please try again.",
                },
            ) from None

    if not isinstance(doc, dict):
        raise HTTPException(
            status_code=503,
            detail={
                "code": "RATE_LIMIT_UNAVAILABLE",
                "message": "Request protection is temporarily unavailable. Please try again.",
            },
        )

    count = doc.get("count", 0)
    if not isinstance(count, int) or count > max_requests:
        retry_after = _retry_after_seconds(now, window_seconds)
        raise HTTPException(
            status_code=429,
            detail={
                "code": "RATE_LIMITED",
                "message": "Too many requests. Please wait and try again.",
            },
            headers={"Retry-After": str(retry_after)},
        )


def ip_rate_limit(
    request: Request,
    db: Any = Depends(get_database),
) -> None:
    """Limits requests by client IP, including unauthenticated callers."""
    enforce_rate_limit(
        db,
        scope="ip",
        identifier=_client_identifier(request),
        max_requests=UNAUTHENTICATED_MAX_REQUESTS,
        window_seconds=WINDOW_SECONDS,
    )


def authenticated_rate_limit(
    user: dict[str, Any] = Depends(get_verified_user),
    db: Any = Depends(get_database),
) -> None:
    """Limits verified authenticated requests per Firebase UID."""
    enforce_rate_limit(
        db,
        scope="user",
        identifier=user["uid"],
        max_requests=AUTHENTICATED_MAX_REQUESTS,
        window_seconds=WINDOW_SECONDS,
    )


def account_deletion_rate_limit(
    user: dict[str, Any] = Depends(get_verified_user_for_account_deletion),
    db: Any = Depends(get_database),
) -> None:
    """Per-UID limiter for deletion, including revoked-token replay attempts."""
    enforce_rate_limit(
        db,
        scope="user",
        identifier=user["uid"],
        max_requests=AUTHENTICATED_MAX_REQUESTS,
        window_seconds=WINDOW_SECONDS,
    )
