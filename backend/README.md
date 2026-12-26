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

2. Install dependencies (reproducible):

   ```bash
   pip install -r requirements.lock.txt
   ```

   `requirements.txt` contains the pinned direct dependencies; `requirements.lock.txt` is the full pinned install set used by Render.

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

For a **physical Android device on the same Wi-Fi/LAN**, run the backend bound to your LAN interface and point the mobile app at your computer's LAN IP (not `localhost`):

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Then set `EXPO_PUBLIC_API_URL=http://<your-computer-lan-ip>:8000` in the app `.env` (restart Expo after changing env). The device and computer must be on the same network, and local firewall rules must allow inbound TCP 8000.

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

- Use an **isolated test database only**. The test database name must contain `test` (and must not be `quoteflow`, `prod`, or `production`); the integration fixture refuses unsafe names.
- **Never** point integration tests at production or application data.
- Do not print or commit database URIs, credentials, tokens, or service-account secrets.
- Real integration tests validate MongoDB transaction/index behavior on the configured deployment; transaction-capable MongoDB (replica set/mongos) is required for full atomicity.

## Account closure (`POST /api/account/delete`)

Authenticated users can close their own QuoteFlow account via `POST /api/account/delete` with:

- a verified Firebase ID token (`Authorization: Bearer <token>`),
- `Idempotency-Key` header (required),
- body `{"confirm": "DELETE"}` (explicit confirmation required).

Behavior:

1. The MongoDB account is closed inside a transaction (`status: "closed"`, `closed_at`), personal business-profile fields are anonymized, and local bootstrap/profile-update request records are removed. If MongoDB transactions are unavailable, the request fails safely with `503 TRANSACTIONS_UNSUPPORTED` and no Firebase changes are made.
2. Only after MongoDB closure is durable, Firebase Admin disables the user (`disabled=True`) and revokes refresh tokens. Partial Firebase failures return `503` and can be retried with the same `Idempotency-Key`; retrying is idempotent and re-verifies durable MongoDB closure inside a transaction before repeating Firebase operations.
3. Financial and statutory records (quotations, invoices, numbering sequences, and their mutation/audit records) are **never deleted**; they are retained for legal, tax, and audit purposes.
4. Closed accounts cannot access protected endpoints or reactivate via bootstrap, including when an anonymized profile placeholder exists without an active account row. Revoked/expired/invalid tokens are rejected for new requests and normal API access.

Replay limitation: once Firebase refresh tokens are revoked and the client's cached ID token expires (or the client signs out), the app may be unable to obtain a token for automatic replay even though it retains the same `Idempotency-Key`. Authentication checks are intentionally not weakened to work around this; a client holding a valid-signature original token can still replay the completed deletion request.

The public `/privacy` screen in the app documents the same retention and deletion policy.

Verification completed: backend unit/route tests, opt-in isolated real-MongoDB replica-set integration tests, and live Firebase verification in a dedicated non-production `quoteflow-deletion-test` project (account disabled, old ID token rejected, and client/quotation records retained after deletion).

## API abuse and input hardening

- Authenticated API routes are rate-limited per Firebase UID and also limited per client IP. Buckets are stored atomically in MongoDB (`rate_limit_buckets`, TTL-indexed) so limits are shared across backend instances. If limiter storage is unavailable, requests fail closed with `503 RATE_LIMIT_UNAVAILABLE`.
- Rate-limit thresholds are configurable through `RATE_LIMIT_AUTHENTICATED_MAX_REQUESTS`, `RATE_LIMIT_UNAUTHENTICATED_MAX_REQUESTS`, and `RATE_LIMIT_WINDOW_SECONDS`. Leave `RATE_LIMIT_CLIENT_IP_HEADER` empty unless a trusted proxy overwrites that header; otherwise client-supplied headers can spoof IP buckets.
- Request bodies larger than `MAX_REQUEST_BODY_BYTES` (default 512000) are rejected with `413 REQUEST_TOO_LARGE`, including streamed bodies.
- Client and quotation searches escape user input before MongoDB regex matching and enforce query-length limits.
- Quotation and invoice payloads use strict bounded schemas (item counts, descriptions, snapshots, GST rates, monetary values). Invoice references (`client_id`, `source_quotation_id`) must belong to the authenticated account, and invoice line totals/tax summaries are calculated and validated server-side.

## Notes

- Backend mutating routes use transaction-aware helpers and fail safely when MongoDB transactions are unsupported.
- Keep test/runtime dependency declarations in `requirements.txt` reproducible for local/CI use.
