from pathlib import Path
from dotenv import load_dotenv
import os

BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

APP_NAME = os.getenv("APP_NAME", "QuoteFlow API")
APP_ENV = os.getenv("APP_ENV", "development").strip().lower() or "development"
API_PREFIX = os.getenv("API_PREFIX", "/api")

MONGODB_URI = os.getenv("MONGODB_URI", "")
MONGODB_DATABASE = os.getenv("MONGODB_DATABASE", "quoteflow")

FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "")
FIREBASE_SERVICE_ACCOUNT_PATH = os.getenv(
    "FIREBASE_SERVICE_ACCOUNT_PATH",
    "./secrets/firebase-service-account.json",
)


def _positive_int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise RuntimeError(f"{name} must be a positive integer.") from exc
    if value <= 0:
        raise RuntimeError(f"{name} must be a positive integer.")
    return value


# Shared MongoDB-backed API abuse controls.
RATE_LIMIT_AUTHENTICATED_MAX_REQUESTS = _positive_int_env(
    "RATE_LIMIT_AUTHENTICATED_MAX_REQUESTS", 120
)
RATE_LIMIT_UNAUTHENTICATED_MAX_REQUESTS = _positive_int_env(
    "RATE_LIMIT_UNAUTHENTICATED_MAX_REQUESTS", 60
)
RATE_LIMIT_WINDOW_SECONDS = _positive_int_env("RATE_LIMIT_WINDOW_SECONDS", 60)
# Optional: only enable behind a trusted proxy that sets/overwrites this header.
RATE_LIMIT_CLIENT_IP_HEADER = os.getenv("RATE_LIMIT_CLIENT_IP_HEADER", "").strip().lower()

# Maximum accepted request body size in bytes.
MAX_REQUEST_BODY_BYTES = _positive_int_env("MAX_REQUEST_BODY_BYTES", 512_000)

if not Path(FIREBASE_SERVICE_ACCOUNT_PATH).is_absolute():
    FIREBASE_SERVICE_ACCOUNT_PATH = str(
        BACKEND_DIR / FIREBASE_SERVICE_ACCOUNT_PATH
    )

DEVELOPMENT_CORS_ORIGINS = [
    "http://localhost",
    "http://localhost:3000",
    "http://localhost:8081",
    "http://127.0.0.1",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:8081",
]


def parse_allowed_origins(raw: str | None, *, app_env: str | None = None) -> list[str]:
    """Parse comma-separated CORS origins.

    Production requires explicit origins (no wildcard fallback).
    Development/testing defaults to local origins when unset.
    """
    env = (app_env or APP_ENV or "development").strip().lower()
    origins = [part.strip() for part in (raw or "").split(",") if part.strip()]

    if env == "production":
        if not origins:
            raise RuntimeError(
                "ALLOWED_ORIGINS must be set to an explicit comma-separated origin list in production."
            )
        if "*" in origins:
            raise RuntimeError("ALLOWED_ORIGINS cannot include '*' in production.")
        # Preserve order while removing duplicates.
        deduped: list[str] = []
        for origin in origins:
            if origin not in deduped:
                deduped.append(origin)
        return deduped

    if not origins:
        return DEVELOPMENT_CORS_ORIGINS.copy()
    if "*" in origins:
        raise RuntimeError("ALLOWED_ORIGINS cannot include '*' when using bearer-token CORS configuration.")
    deduped = []
    for origin in origins:
        if origin not in deduped:
            deduped.append(origin)
    return deduped


ALLOWED_ORIGINS = parse_allowed_origins(os.getenv("ALLOWED_ORIGINS"), app_env=APP_ENV)
