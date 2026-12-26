# QuoteFlow

QuoteFlow is an Android-first business document app for Indian freelancers and small service businesses. It helps manage clients, quotations, and GST-aware invoice drafts with a mobile-first workflow.

## Current architecture

- **Mobile app:** Expo + React Native + TypeScript + Expo Router
- **Authentication:** Firebase Authentication (email/password, ID token verified by backend)
- **Backend API:** FastAPI (Python)
- **Database:** MongoDB Atlas (transaction-capable deployment required for full mutation atomicity)

> Legacy/reference: earlier project phases explored a Supabase-based design. Supabase materials may exist locally for reference, but the active application architecture is Firebase + FastAPI + MongoDB.

## Repository layout

- `src/` — Expo Router app and mobile features
- `backend/` — FastAPI backend, MongoDB data access, Firebase Admin verification, backend tests
- `assets/` — app assets
- `docs`/status files in repo root (`DEVELOPMENT_STATUS.md`, `ARCHITECTURE.md`, `PROJECT_CONTEXT.md`)

## Prerequisites

- Node.js (LTS recommended) and npm
- Python 3.12+ (for backend)
- A Firebase project (for mobile auth / backend token verification)
- A MongoDB Atlas deployment (replica set / transaction-capable) for backend runtime and real integration tests

## Frontend (Expo app) setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create local environment file from the example (do **not** commit secrets):

   ```bash
   cp .env.example .env
   ```

3. Fill in the required public Firebase/API values in `.env` (see `.env.example` for keys). Never put service-account credentials or private secrets in Expo `EXPO_PUBLIC_*` variables.

4. Start the app:

   ```bash
   npm run start
   ```

Other useful commands:

```bash
npm run android
npm run ios
npm run web
npm run lint
npm test
npx tsc --noEmit
```

## Backend (FastAPI) setup

See [`backend/README.md`](backend/README.md) for full backend instructions.

Quick start:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.lock.txt
cp .env.example .env
# Edit backend/.env with local/dev values (never commit real credentials)
uvicorn app.main:app --reload
```

For production deployment on Render, see [`backend/render.yaml`](backend/render.yaml).

## Web / PWA build

```bash
npx expo export --platform web
```

Outputs a static SPA/PWA bundle in `dist/` (including `manifest.webmanifest`, `sw.js`, `offline.html`, `_redirects`, and `/privacy`).

## Environment configuration

- Root `.env.example` — Expo/Firebase public config and API URL.
- `backend/.env.example` — backend runtime config (MongoDB, Firebase Admin service-account path, app settings).

Use example files as templates only. Do not commit `.env` files, Firebase service-account JSON files, or real credentials.

## Tests

### Frontend
```bash
npm test
```

### Backend (isolated fake DB / unit-style API tests)
```bash
cd backend
source .venv/bin/activate
python -m pytest -q
```

### Backend real MongoDB integration tests (opt-in)
Real MongoDB integration tests are skipped unless `MONGODB_TEST_URI` and `MONGODB_TEST_DATABASE` are explicitly set to an **isolated test database**.

```bash
cd backend
source .venv/bin/activate
MONGODB_TEST_URI="<isolated-test-db-uri>" MONGODB_TEST_DATABASE="<isolated-test-db-name>" python -m pytest -q tests/test_real_mongo_integration.py
```

**Warning:** use an isolated test database only; the test database name must contain `test`. Never point integration tests at production or application data.

## Project status

See [`DEVELOPMENT_STATUS.md`](DEVELOPMENT_STATUS.md) for milestone progress, verified test results, and known limitations.
