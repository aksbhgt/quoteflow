import firebase_admin
from firebase_admin import credentials

from app.core.config import (
    FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_PATH,
)

firebase_app = None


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
        credential = credentials.Certificate(FIREBASE_SERVICE_ACCOUNT_PATH)
        firebase_app = firebase_admin.initialize_app(
            credential,
            {"projectId": FIREBASE_PROJECT_ID},
        )

    return firebase_app
