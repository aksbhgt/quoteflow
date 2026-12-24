from __future__ import annotations

from typing import Any, Callable, TypeVar

from pymongo.errors import OperationFailure, PyMongoError

T = TypeVar("T")


class TransactionNotSupportedError(RuntimeError):
    pass


def _is_transactions_unsupported(exc: Exception) -> bool:
    if isinstance(exc, OperationFailure):
        msg = str(exc).lower()
        code = getattr(exc, "code", None)
        # Common cases: standalone mongod / not a replica set / transactions not supported.
        if code == 20:
            return True
        if "transaction numbers are only allowed on a replica set member or mongos" in msg:
            return True
        if "transactions are not supported" in msg:
            return True
    return False


def run_in_transaction(db: Any, callback: Callable[[Any], T]) -> T:
    """Run callback(session) inside a MongoDB transaction.

    No non-transactional fallback is used. If transactions are unsupported by the
    deployment, fail safely with TransactionNotSupportedError.
    """
    client = getattr(db, "client", None)
    if client is None:
        raise TransactionNotSupportedError(
            "MongoDB client is unavailable; transactions cannot be started."
        )

    try:
        with client.start_session() as session:
            try:
                return session.with_transaction(callback)
            except OperationFailure as exc:
                if _is_transactions_unsupported(exc):
                    raise TransactionNotSupportedError(
                        "MongoDB transactions are not supported by the current deployment. "
                        "A replica set or mongos deployment is required for atomic multi-document mutations."
                    ) from exc
                raise
            except PyMongoError as exc:
                # Some drivers/configurations surface support issues differently.
                if _is_transactions_unsupported(exc):
                    raise TransactionNotSupportedError(
                        "MongoDB transactions are not supported by the current deployment. "
                        "A replica set or mongos deployment is required for atomic multi-document mutations."
                    ) from exc
                raise
    except AttributeError as exc:
        # Fake/unsupported client surface.
        raise TransactionNotSupportedError(
            "MongoDB transactions are not supported by the current client/deployment."
        ) from exc
