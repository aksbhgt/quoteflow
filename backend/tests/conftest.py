import os
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Ensure required env vars exist for module imports during tests.
os.environ.setdefault("APP_NAME", "QuoteFlow API")
os.environ.setdefault("API_PREFIX", "/api")
os.environ.setdefault("MONGODB_URI", "mongodb://localhost:27017")
os.environ.setdefault("MONGODB_DATABASE", "quoteflow_test")
os.environ.setdefault("FIREBASE_PROJECT_ID", "test-project")
os.environ.setdefault("FIREBASE_SERVICE_ACCOUNT_PATH", "./secrets/firebase-service-account.json")


@pytest.fixture(autouse=True)
def _no_real_services(monkeypatch):
    # Prevent tests from connecting to real external services during app lifespan.
    monkeypatch.setattr("app.main.connect_mongodb", lambda: None)
    monkeypatch.setattr("app.main.close_mongodb", lambda: None)
    monkeypatch.setattr("app.main.initialize_firebase", lambda: None)
    yield
