# QuoteFlow Backend

FastAPI backend for QuoteFlow.

- **Framework:** FastAPI
- **Auth:** Firebase Admin SDK (verifies Firebase ID tokens)
- **Database:** MongoDB (Atlas / transaction-capable deployment recommended)

## Prerequisites

- Python 3.12+
- Access to a MongoDB deployment (transaction-capable for full mutation atomicity)
- Firebase project credentials for backend verification (service-account JSON file path configured via env)

## Setup

1. Create and activate a virtual environment:

   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   ```

2. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

3. Create local env file from the example (never commit real secrets):

   ```bash
   cp .env.example .env
   ```

4. Edit `backend/.env` with local/development values. See `backend/.env.example` for required keys:
   - `APP_ENV`, `APP_NAME`, `API_PREFIX`
   - `MONGODB_URI`, `MONGODB_DATABASE`
   - `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_PATH`

   Do not commit `.env` or Firebase service-account JSON files.

## Run (development)

From `backend/` with the virtual environment activated:

```bash
uvicorn app.main:app --reload
```

The API uses the configured `API_PREFIX` (default `/api`).

## Test commands

Run backend tests from the `backend/` directory:

```bash
source .venv/bin/activate
python -m pytest -q
```

## Real MongoDB integration tests (opt-in)

`tests/test_real_mongo_integration.py` is **skipped by default** unless both environment variables are set:

- `MONGODB_TEST_URI`
- `MONGODB_TEST_DATABASE`

Example:

```bash
cd backend
source .venv/bin/activate
MONGODB_TEST_URI="<isolated-test-db-uri>" MONGODB_TEST_DATABASE="<isolated-test-db-name>" python -m pytest -q tests/test_real_mongo_integration.py
```

### Safety warning (required)

- Use an **isolated test database only**.
- **Never** point integration tests at production or application data.
- Do not print or commit database URIs, credentials, tokens, or service-account secrets.
- Real integration tests validate MongoDB transaction/index behavior on the configured deployment; transaction-capable MongoDB (replica set/mongos) is required for full atomicity.

## Notes

- Backend mutating routes use transaction-aware helpers and fail safely when MongoDB transactions are unsupported.
- Keep test/runtime dependency declarations in `requirements.txt` reproducible for local/CI use.
