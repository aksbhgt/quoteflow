# QuoteFlow — Architecture

## Current architecture (active)

QuoteFlow currently uses an Expo mobile client with a FastAPI backend.

### Mobile app
- **Stack:** Expo + React Native + TypeScript + Expo Router
- **Responsibilities:**
  - UI and navigation
  - Form validation for UX
  - Firebase Authentication (client-side sign-in/session)
  - Calling backend API endpoints with Firebase ID token (`Authorization: Bearer ...`)
  - Local draft/business workflows as currently implemented in the app
  - PDF generation/sharing on-device (Expo Print / Sharing) where implemented

### Backend API
- **Stack:** FastAPI (Python), Firebase Admin SDK, PyMongo
- **Responsibilities:**
  - Verify Firebase ID tokens (including revoked/expired/invalid/disabled-user checks)
  - Enforce account bootstrap/profile access rules
  - Enforce tenant ownership (account-scoped data access)
  - Validate request payloads (strict schemas)
  - Apply idempotency and optimistic concurrency controls
  - Execute MongoDB mutations using transactions where supported

### Data store
- **Database:** MongoDB Atlas (transaction-capable deployment required for full multi-document atomicity)
- **Core collections (current backend):** accounts, business_profiles, clients, quotations, invoices, and idempotency/mutation/sequence records
- **Key integrity controls:**
  - Account-scoped queries (`account_uid` ownership)
  - Optimistic version checks (`expected_version` / version increments)
  - Deterministic idempotency fingerprints and stored replay responses
  - Unique indexes for idempotency/numbering constraints
  - MongoDB transactions for multi-document mutations (fail-safe 503 when unsupported)

### Main API areas (current)
- Health
- Account bootstrap / business profile
- Clients CRUD
- Quotations CRUD + status transitions
- Invoices (draft-only backend behavior; no finalization/number allocation in current hardened backend path)

## Security principles (current)
- Never trust client-supplied ownership identifiers for authorization.
- Backend derives identity from verified Firebase token.
- Protected endpoints require active (non-closed) account access.
- Closed accounts cannot access protected endpoints or bootstrap/reactivate.
- No automatic deletion/purge of financial records on account closure.
- No secrets/service-account credentials in the mobile app.
- Use isolated test databases for real Mongo integration tests; never production.

## PDF / document rendering
- PDF generation remains on-device using Expo Print / Sharing.
- Draft documents must be clearly labeled (e.g. draft watermark) where applicable.
- Do not store PDFs in MongoDB.

## Legacy/reference (Supabase exploration)

The repository contains historical Supabase-oriented planning/migration material (`supabase/` local reference directory, older status notes). This is retained for historical context only and is **not** the active runtime architecture.

Historical Supabase design ideas included:
- Supabase Auth + PostgreSQL + RLS + RPC/Edge Functions
- SQL migrations/pgTAP for account/document workflows
- Server-side invoice numbering/finalization RPC contracts (not the active Mongo/Firebase runtime)

If Supabase is revisited in the future, it requires a deliberate migration plan and compatibility verification. Do not treat Supabase docs/artifacts as the current production architecture.
