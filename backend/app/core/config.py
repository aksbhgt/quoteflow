from pathlib import Path
from dotenv import load_dotenv
import os

BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

APP_NAME = os.getenv("APP_NAME", "QuoteFlow API")
APP_ENV = os.getenv("APP_ENV", "development")
API_PREFIX = os.getenv("API_PREFIX", "/api")

MONGODB_URI = os.getenv("MONGODB_URI", "")
MONGODB_DATABASE = os.getenv("MONGODB_DATABASE", "quoteflow")

FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "")
FIREBASE_SERVICE_ACCOUNT_PATH = os.getenv(
    "FIREBASE_SERVICE_ACCOUNT_PATH",
    "./secrets/firebase-service-account.json",
)

if not Path(FIREBASE_SERVICE_ACCOUNT_PATH).is_absolute():
    FIREBASE_SERVICE_ACCOUNT_PATH = str(
        BACKEND_DIR / FIREBASE_SERVICE_ACCOUNT_PATH
    )
