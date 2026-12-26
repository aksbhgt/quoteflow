from pathlib import Path

import firebase_admin
from firebase_admin import credentials

from app.core.config import (
    FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_PATH,
)

firebase_app = None


def get_firebase_service_account_path() -> str:
    path = Path(FIREBASE_SERVICE_ACCOUNT_PATH)
    if not path.is_absolute():
        # config already resolves relative paths, but keep this defensive.
        from app.core.config import BACKEND_DIR

        path = BACKEND_DIR / path
    return str(path)


def initialize_firebase():
    global firebase_app

    if not FIREBASE_PROJECT_ID:
        raise RuntimeError("FIREBASE_PROJECT_ID is not configured")

    if not FIREBASE_SERVICE_ACCOUNT_PATH:
        raise RuntimeError("Firebase service-account path is not configured")

    if firebase_app is not None:
        return firebase_app

    try:
        firebase_app = firebase_admin.get_app()
    except ValueError:
        credential = credentials.Certificate(get_firebase_service_account_path())
        firebase_app = firebase_admin.initialize_app(
            credential,
            {"projectId": FIREBASE_PROJECT_ID},
        )

    return firebase_app


def disable_firebase_user(uid: str) -> None:
    """Disable a Firebase user account (idempotent for already-disabled users)."""
    from firebase_admin import auth as firebase_auth

    firebase_auth.update_user(uid, disabled=True)


def revoke_firebase_refresh_tokens(uid: str) -> None:
    """Revoke refresh tokens so existing sessions cannot mint new ID tokens."""
    from firebase_admin import auth as firebase_auth

    firebase_auth.revoke_refresh_tokens(uid)
