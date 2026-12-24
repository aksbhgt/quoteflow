from __future__ import annotations

import hashlib
import json
from typing import Any

from fastapi import HTTPException


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def mutation_fingerprint(
    *,
    operation: str,
    resource_id: str | None = None,
    expected_version: int | None = None,
    payload: Any = None,
) -> str:
    return sha256_hex(
        canonical_json(
            {
                "operation": operation,
                "resource_id": resource_id,
                "expected_version": expected_version,
                "payload": payload,
            }
        )
    )


def ensure_same_fingerprint(existing: dict[str, Any], fingerprint: str) -> None:
    existing_fp = existing.get("fingerprint")
    if existing_fp != fingerprint:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "IDEMPOTENCY_KEY_CONFLICT",
                "message": "Idempotency key was already used with a different request payload.",
            },
        )


def ensure_matching_operation(existing: dict[str, Any], *, operation: str, resource_id: str | None = None) -> None:
    if existing.get("operation") != operation:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "IDEMPOTENCY_KEY_CONFLICT",
                "message": "Idempotency key was already used for a different operation.",
            },
        )
    if resource_id is not None and existing.get("resource_id") != resource_id:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "IDEMPOTENCY_KEY_CONFLICT",
                "message": "Idempotency key was already used for a different resource.",
            },
        )

def replay_response(existing: dict[str, Any], *, operation: str, fingerprint: str, resource_id: str | None = None) -> dict[str, Any]:
    ensure_matching_operation(existing, operation=operation, resource_id=resource_id)
    ensure_same_fingerprint(existing, fingerprint)
    response = existing.get("response")
    if response is None:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "IDEMPOTENCY_INCOMPLETE",
                "message": "A previous request with this idempotency key did not complete. Use a new idempotency key.",
            },
        )
    if not isinstance(response, dict):
        raise HTTPException(status_code=500, detail={"code": "IDEMPOTENCY_RECORD_INVALID", "message": "Stored idempotency response is invalid."})
    return response
