# QuoteFlow — Development Status

> **Correction (2026-12-29 audit):** statements below that backend invoices are "draft-only" or that finalisation is "disabled" are out of date. `backend/app/routers/invoices.py` exposes finalise (with server-side number allocation) and cancel endpoints. The owner must confirm this is intended and have the GST behaviour reviewed by a CA before release. See `CLAUDE_VERIFICATION_REPORT.md`.

## Current active architecture (authoritative)
- **Mobile app:** Expo + React Native + TypeScript + Expo Router
- **Authentication:** Firebase Authentication (mobile) + Firebase Admin token verification (backend)
- **Backend:** FastAPI (Python)
- **Database:** MongoDB Atlas (transaction-capable deployment required for full mutation atomicity)

Historical Supabase/Neon exploration notes are retained below under **Historical / reference (not active architecture)**.

## Current snapshot (completed vs pending)

### Implemented and verified (backend)
- Firebase-authenticated FastAPI/MongoDB backend foundation.
- Account bootstrap/profile endpoints with ownership and closed-account protections.
- Clients, quotations, and invoice-draft API flows (tenant-scoped).
- Idempotency fingerprints + stored replay responses for protected mutations.
- Optimistic concurrency (`expected_version`) with conflict responses.
- MongoDB transaction helper for multi-document mutations (fail-safe `503 TRANSACTIONS_UNSUPPORTED` when transactions are unavailable).
- Closed-account access blocking (no bootstrap/reactivation).
- Account-deletion endpoint (`POST /api/account/delete`) with explicit confirmation, idempotent retries, MongoDB account closure, Firebase user disable + refresh-token revocation, personal-profile anonymization, replay closure re-verification, and financial/audit record preservation.
- **Latest verified backend test result (recorded):** **87 passed, 13 skipped, 1 warning** in the default fake-DB run; opt-in isolated local MongoDB replica-set integration run: **13 passed**. Warning: existing Starlette/httpx TestClient deprecation.

### Implemented (mobile / app-side)
- Expo SDK 58 + Expo Router app foundation and Tactile Ledger UI system.
- Client management (create/edit/delete/list/search/detail).
- Quotation management (draft create/edit/delete, status flow, line items, discounts, local PDF/share flows as implemented).
- GST-aware invoice draft management on mobile (create/edit/delete drafts, conversion from quotation, tax breakdown UI, local numbering/finalization/cancel flows in mobile-local implementation).
- Firebase mobile auth integration and guarded app routing/bootstrap-profile flow (code present in working tree).
- Automated mobile checks previously recorded in project history (see historical notes below); current release readiness still requires environment-specific end-to-end verification.

### Pending release work
- Production-ready mobile/backend environment configuration (Firebase/Mongo/Expo envs) and deployment hardening.
- Full end-to-end user-flow verification in target environments (mobile + backend + real auth).
- Backend invoice **issuance/finalization** and statutory number allocation policy + implementation (**currently disabled/not supported on backend**).
- Production deployment verification for account closure after release configuration (automated tests, isolated local MongoDB replica-set integration, and live Firebase verification in the dedicated `quoteflow-deletion-test` project are complete; production deployment verification remains).
- Broader release/docs cleanup and operational runbooks.

### Known limitations
- **Backend invoice issuance/finalization disabled:** backend invoice APIs are draft-only. No backend statutory invoice numbering/allocation, finalization, issuance, or cancellation issuance workflow is supported. Mobile-local finalization/numbering behavior (if present in app flows) is **not** backend issuance support.
- **Transaction deployment requirement:** full backend atomicity requires transaction-capable MongoDB (replica set/mongos). Non-transaction deployments return `503 TRANSACTIONS_UNSUPPORTED` for guarded mutations.
- **Real integration tests are opt-in:** must run only against an explicitly configured isolated test database (`MONGODB_TEST_URI` / `MONGODB_TEST_DATABASE`), never production.
- **Account closure:** closure API and Settings confirmation flow implemented with permanent access denial; financial documents/statutory numbering/audit records are retained (not silently deleted).
- **Client token availability after Firebase revocation (M3):** once Firebase refresh tokens are revoked and the cached ID token expires (or the client signs out), the mobile client may be unable to obtain a token to send an automatic idempotent deletion replay. The backend replay path remains available to clients holding a valid-signature original token; authentication is **not** weakened (revoked/expired/disabled tokens are never allowed for new requests or normal API access) to work around this.
- **Draft-only invoices:** backend and release scope use draft-based invoices; statutory invoice issuance/finalization and statutory numbering are intentionally not implemented.
- **Mobile local-numbering caveat:** mobile-local sequence behavior must not be treated as statutory/server-issued numbering.

## Backend security & data-integrity hardening (2026-12-24, `feat/business-profile-gst`)

**Status:** implemented and verified (backend scope).

Completed (backend only):
- Added deterministic SHA-256 idempotency fingerprints (`backend/app/core/idempotency.py`) for client/quotation/invoice/bootstrap/profile-update mutations (operation + resource ID where applicable + expected version + normalized payload parameters).
- Same idempotency key + same operation/resource + same fingerprint replays the **exact originally stored response** (including after the resource later changes). Same key + different payload/operation/resource/expected-version/target-status returns HTTP 409 `IDEMPOTENCY_KEY_CONFLICT`.
- Idempotency mutation records store fingerprint/operation/resource/version/response; duplicate-key races are handled by re-reading and validating the committed record (no silent `DuplicateKeyError` ignore). Existing create records are never used to recreate missing resources.
- Delete replays return the original stored delete response and validate fingerprint (including expected version). Quotation status idempotency includes target status in fingerprint; no-op status requests are recorded consistently.
- Optimistic concurrency checks preserved (expected version + atomic version-filtered updates; stale writes return 409 `VERSION_CONFLICT`).
- Multi-document mutations now run through a reusable MongoDB transaction helper (`backend/app/db/transactions.py`) using PyMongo sessions + `with_transaction(...)` (retry handled by PyMongo). Covered flows: client/quotation/invoice create+idempotency record, update+record, delete+record, quotation sequence allocation+quotation create+record, account creation+profile creation+bootstrap record, profile update+record.
- **No non-transactional fallback** is used. If transactions are unsupported/unavailable, endpoints fail safely with HTTP 503 `TRANSACTIONS_UNSUPPORTED` and a deployment requirement message.
- Account access control: protected endpoints require an active provisioned account; closed accounts are rejected (403). Bootstrap rejects closed accounts and does not recreate/reactivate them.
- Firebase token verification, email verification, revoked/expired/invalid token handling, and disabled-user checks preserved (fail-closed).

Automated tests added/updated (isolated fake DB / fake session, no production Mongo/Firebase): original-response replay after resource change, missing-resource create-record does not recreate, same-key different-payload conflict, key reuse across operations, update replay, delete replay + mismatched expected-version fingerprint conflict, quotation status replay/no-op recording + different target-status conflict, concurrent optimistic update conflict, bootstrap races (matching/mismatching payload), bootstrap replay after profile change, cross-account read/update/delete rejection, closed-account protected-endpoint/bootstrap rejection.
- Real-Mongo integration tests (opt-in, isolated test DB only) are implemented in `backend/tests/test_real_mongo_integration.py` and cover transaction commit/rollback, concurrent same-idempotency-key behavior, real API tenant isolation, idempotent replay/conflict, concurrent identical API create requests, closed-account access/bootstrap denial, account-deletion replay closure re-verification, anonymized-placeholder bootstrap rejection, and concurrent same-key account deletion.

**Latest verified backend test run (recorded):**
- Command scope: full backend test suite with real MongoDB Atlas integration enabled (isolated test database).
- Result: **54 passed, 0 skipped, 1 warning**.
- Warning: existing Starlette/httpx `TestClient` deprecation warning (not a product failure).
- Verified by this run: transaction commit, transaction rollback, concurrency handling, tenant isolation, idempotency replay/conflict behavior, and account-closure protections.

## Account closure / data-retention policy (2026-12-24 milestone, backend)

- **Access control:** closed accounts are denied access to protected API endpoints (HTTP 403 `ACCOUNT_CLOSED`). Closed accounts cannot bootstrap or reactivate themselves.
- **No automatic deletion:** closing/marking an account closed does **not** automatically delete business profiles, clients, quotations, invoices, or related financial/idempotency records. No account-closure operation may silently delete financial records.
- **No automatic purge/retention timer:** no scheduled purging, background deletion job, or fixed retention duration is implemented.
- **Permanent deletion policy:** permanent deletion requires a separately reviewed policy/process accounting for applicable legal and accounting obligations. It is not implemented in this milestone.
- **Implemented account closure (`POST /api/account/delete`):**
  - Requires a verified Firebase ID token and explicit body `{"confirm": "DELETE"}` plus `Idempotency-Key`.
  - Ordering: MongoDB account closure/commit first (fail-safe if Mongo fails), then Firebase user disable + refresh-token revocation. Partial Firebase failures return 503 and can be retried idempotently with the same key.
  - Incomplete-Firebase replay re-verifies durable MongoDB closure inside a transaction before repeating Firebase side effects (re-closes a re-activated account and completes profile anonymization if needed); bootstrap rejects an anonymized profile placeholder when no valid active account exists.
  - Unique `(firebase_uid, request_id)` index on `account_delete_requests` plus `DuplicateKeyError` replay handling ensure concurrent same-key deletions produce one logical request without duplicate side effects.
  - Anonymizes business-profile personal fields (owner/business name/GSTIN/address/state code), removes local bootstrap/profile-update request records, and preserves quotations, invoices, quotation sequences, and financial mutation/audit records.
  - Closed accounts cannot access protected endpoints or reactivate via bootstrap.
  - Known client limitation (M3): after Firebase refresh-token revocation, the app may not be able to obtain a token for automatic replay once its cached ID token expires; authentication checks are intentionally not weakened to enable replay.
  - App Settings exposes a typed `DELETE` confirmation flow and clears local authenticated state after server-side closure.
  - Public `/privacy` page documents Firebase/MongoDB usage, data collected/purpose/retention, account closure, financial-record retention, and deletion requests.
  - Discoverable Privacy Policy links are shown on the public sign-in/landing screen and in Settings.

**Latest verification (recorded):**
- Backend default suite: `./.venv/bin/python -m pytest -q` → **77 passed, 13 skipped, 1 warning** (skipped tests require opt-in isolated real MongoDB env vars; includes concurrent same-key deletion and replay closure verification tests).
- Backend real-MongoDB integration: isolated local MongoDB replica-set run → **13 passed** (account closure, anonymization, financial-record retention, idempotent/partial-failure retries, replay closure re-verification, anonymized-placeholder bootstrap rejection, concurrent same-key deletion, and closed-account access prevention).
- Live Firebase verification: dedicated non-production `quoteflow-deletion-test` project → account disabled, old ID token rejected, and client/quotation records retained after deletion. This was verified with the dedicated test project only; no production Firebase/MongoDB/Render/Cloudflare settings were changed.
- Frontend: `npm test -- --runInBand` → **22 suites, 378 passed, 9 failed**; `npx tsc --noEmit` passed; `npx expo lint` → 0 errors (3 pre-existing unrelated warnings); `npx expo export --platform web` passed (includes `/privacy` route, SPA `_redirects`, manifest, and service worker).
  - The 9 failures (4 `authenticatedApiRequest` + 5 `pdf-export`) are pre-existing on baseline and unrelated to this phase (verified identical on stashed baseline).
- Still pending: production deployment verification and physical-device verification.

## Firebase auth persistence / Phase 9.3 (2026-12-26)

**Status:** implemented and verified (mobile auth scope).

- **Native:** Firebase auth persistence moved from unencrypted AsyncStorage to an encrypted SecureStore-backed adapter (`src/features/auth/auth-persistence.ts`), wired via Firebase's `getReactNativePersistence(secureStoreStorage)` in `src/features/auth/firebase-client.ts`. Values are encrypted at rest (iOS Keychain / Android EncryptedSharedPreferences). SecureStore failures are thrown — no silent fallback to AsyncStorage. SecureStore is native-only (`expo-secure-store/web` exports `{}`); web keeps browser-based persistence.
- **Web:** Firebase web auth now uses `indexedDBLocalPersistence` when available (fallback: `browserLocalPersistence`, then `inMemoryPersistence`). IndexedDB is same-origin and not exposed via `document.cookie`, but does NOT prevent token theft through XSS: any JavaScript running on the origin can read IndexedDB. Browser-side storage is not a trust boundary; treat the ID token as accessible to same-origin JavaScript.
- **Initialization guarantee:** `initializeAuthPersistence()` must be called at app root before consuming auth state so the persistence adapter is wired up first.
- **Migration:** `locateLegacyAuthSession()` / `writeLegacyAuthSessionToSecureStore()` are provided as best-effort helpers. AsyncStorage data is never deleted or modified. Safe migration of existing native sessions cannot be guaranteed because Firebase's internal AsyncStorage persistence key is not part of Firebase's public API; existing users may require a one-time re-sign-in if their payload cannot be located/copied to SecureStore. This is a reported limitation, not a bug.
- **Behavior preserved:** login, signup, email verification, logout, token refresh, and account deletion all route through `getFirebaseAuth()`; persistence adapter swap is transparent to callers. Account switching cannot reuse another user's session (Firebase keys persisted state per-UID; `signOut` clears Firebase state).
- **Known limitation:** existing native sessions persisted to unencrypted AsyncStorage cannot be securely migrated without Firebase documenting the persistence key; do not clear them silently.

**Verification:**
- `src/features/auth/__tests__/firebase-client.test.ts`: 6 passed (native SecureStore persistence, web IndexedDB persistence, fallbacks, reuse, already-initialized).
- `src/features/auth/__tests__/auth-persistence.test.ts`: 12 passed (adapter read/write/delete error handling, legacy session location/write).
- Full frontend suite: 378 passed, 9 failed — the 9 failures (4 `api-client` + 5 `pdf-export`) are pre-existing on baseline and unrelated to this phase.
- `npx tsc --noEmit`: passed; `npx expo lint`: 0 errors (3 pre-existing unrelated warnings); `npx expo export --platform web`: passed.


## Dependency security / reproducible builds / Phase 9.5 (2026-12-26)

**Status:** audited and remediated (local verification; no production changes).

### Frontend (npm / Expo SDK 58)
- **Audit command:** `npm audit --json` (npm 12.2.3, Node 26.15.0).
- **Confirmed vulnerability (fixed):** `minimatch` 10.2.6 (transitive via `expo@58.1.5` -> `@expo/fingerprint@0.22.0`, build-time fingerprint tooling). Advisories: GHSA-g3hv-75wg-m249 (globparts DoS, moderate) and GHSA-c859-jr93-m5j4 (`minimatch.escape()` semantic issue, moderate). npm reported 3 moderate vulns total (same chain).
- **Remediation:** added targeted npm override in `package.json`: `@expo/fingerprint.minimatch=11.0.27` (patched; `@expo/fingerprint` declares `^10.2.6` but no patched 10.x exists). Lockfile updated; `npm audit` reports 0 vulnerabilities.
- **Compatibility:** no Expo SDK / React Native package upgrades; override is limited to `@expo/fingerprint` build tooling.
- **Unnecessary deps:** no safe removals identified (runtime deps align with Expo Router/SDK and app features). No blind upgrades.

### Backend (Python 3.12 / venv)
- **Audit command:** `./backend/.venv/bin/pip-audit`.
- **Confirmed vulnerabilities (tooling, fixed locally):** `pip==24.0` in venv had 12 reported PYSEC entries (duplicates; fixed by pip 25.3/26.0/26.1/26.1.2/26.2+). Upgraded venv pip to `26.3.1`. No runtime application package vulnerabilities reported by pip-audit.
- **Reproducibility remediation:** pinned direct backend deps in `backend/requirements.txt` to verified installed-compatible versions (`fastapi==0.168.4`, `uvicorn[standard]==0.58.0`, `pydantic-settings==2.16.4`, `pymongo==4.20.3`, `firebase-admin==7.8.0`, `python-dotenv==1.2.4`, `pytest==9.2.0`, `httpx==0.28.1`). Added `backend/requirements.lock.txt` (full pinned transitive freeze, 61 packages, excluding pip-audit tooling packages). Updated `backend/render.yaml` build command to install from `requirements.lock.txt`; updated `backend/README.md`.
- **No blind upgrades:** versions pinned to already-installed/tested versions.

### CI / reproducibility notes
- **Existing GitHub Actions workflows:** none found (`.github/workflows` absent).
- **Recommended minimal gates (no paid services):** `npm ci --include=dev --ignore-scripts` + `npm audit --omit=dev`/full audit policy, `npx tsc --noEmit`, `npx expo lint`, `npm test -- --runInBand --watchAll=false`, `npx expo export --platform web`; backend `python -m pip install -r backend/requirements.lock.txt`, `python -m pip_audit -r backend/requirements.lock.txt` (or venv audit), `python -m pytest -q`. Not added as workflows in this phase.

### Verification
- `npm audit --json`: 0 vulnerabilities.
- `npm ls minimatch`: `minimatch@11.0.27 overridden` under `@expo/fingerprint`.
- Fresh-venv install from `backend/requirements.lock.txt`: succeeded.
- Backend tests: `87 passed, 13 skipped, 1 warning` (existing StarletteDeprecationWarning).
- Frontend tests: `386 passed, 9 failed` (same 9 pre-existing failures: 4 `api-client` + 5 `pdf-export`).
- `npx tsc --noEmit`: passed.
- `npx expo lint`: 0 errors, 3 pre-existing warnings.
- `npx expo export --platform web`: passed.

### Remaining advisories / accepted risks
- No current npm/pip-audit advisories reported after remediation.
- Transitive deps remain subject to future advisories; no automated CI gate exists yet (recommendation above).
- `npm ci`/install in environments with `NODE_ENV=production` omits devDependencies unless `--include=dev` is set (environment caveat).
- The minimatch override is intentionally narrow (`@expo/fingerprint` only); remove it when Expo ships a fingerprint dependency that resolves to a patched minimatch in-range.

## Local business-data cleanup / Phase 9.4 (2026-12-26)

**Status:** implemented and verified (targeted).

- **Audit (local persistence keys):** user-specific business data is stored in AsyncStorage as account-scoped keys under `@quoteflow/accounts/<firebase-uid>/...` (business profile cache; future account-scoped records use the same prefix) and as legacy global keys (`@quoteflow/business_profile`, `@quoteflow/clients`, `@quoteflow/quotations`, `@quoteflow/quotation_sequence`, `@quoteflow/invoices`, `@quoteflow/invoice_sequence`). Auth-control request IDs are stored in SecureStore/localStorage (`@quoteflow/bootstrap-request:*`, `@quoteflow/delete-account-request:*`). Firebase auth session persistence is handled separately (native encrypted SecureStore adapter / web IndexedDB chain) and is not cleared by this business-data cleanup. No other app-preference keys were identified.
- **Logout cleanup:** explicit `signOut()` now signs out of Firebase first, then best-effort clears the signed-out user's account-scoped AsyncStorage business data, legacy global business-data keys, pending in-memory profile updates, and auth-control request IDs. If local cleanup fails, the function throws a clear error after Firebase sign-out has already completed; AuthContext still resets in-memory auth state.
- **Account-deletion cleanup:** local business-data cleanup runs only after the server confirms account deletion (`POST /api/account/delete` success path). Failed server-side deletion does not clear local business data or delete-request/bootstrap state needed for retry/idempotency.
- **Account switching / auth-state changes:** AuthContext clears previous UID's local business data on verified-user/account transitions as defense-in-depth (best-effort, non-blocking), preventing cross-account exposure on shared devices. It does not clear on initial load when there is no previous verified user.
- **Safety boundaries:** cleanup only targets known legacy business-data keys and `@quoteflow/accounts/<uid>/...` keys; it does not clear Firebase auth persistence, SecureStore auth-control keys managed by auth-service, or non-user app preferences.
- **Known limitation:** legacy global business-data keys have no verified owner; they are removed on logout/confirmed deletion/account switch to prevent leakage, which also means they are not preserved as cross-account shared data.

**Verification:**
- `src/features/auth/__tests__/local-data-cleanup.test.ts`: passed (account-scoped cleanup, legacy cleanup, preference preservation, account-switch isolation, storage-failure fallback, key-enumeration fallback).
- `src/features/auth/__tests__/auth-service.test.ts`: passed (logout clears local business data/preserves preferences, logout cleanup failure after Firebase sign-out, confirmed deletion clears local data, failed server deletion preserves local data/request IDs).
- `src/features/auth/__tests__/account-storage.test.ts`: passed.
- `npx tsc --noEmit`: passed.
- `npx expo lint`: 0 errors, 3 pre-existing warnings (`documents.tsx` duplicate import, `business-profile-screen.tsx` hook dep).
- Full frontend/backend suites not rerun in this step; prior baseline remains as recorded above.

## Mobile functionality (implemented / recorded)

- [x] Node.js 26.15.0 configured through NVM.
- [x] Expo SDK 58 project initialized.
- [x] Expo Router and TypeScript installed.
- [x] Design tokens and theme system (Tactile Ledger palette, spacing, fonts).
- [x] Four-tab navigation (Home, Documents, Clients, Settings).
- [x] Client management: add, edit, delete, list with search, detail view.
  - AsyncStorage persistence.
  - GSTIN, phone, email and address validation.
- [x] Quotation management: create, edit, delete (drafts), list with search, detail view.
  - Multi-line-item entry with per-item discount.
  - Quotation-level discount on the subtotal.
  - INR formatting with Indian number grouping (₹1,23,456.00).
  - Half-up rounding to 2 decimal places throughout.
  - Quotation numbering: QTN-YYYY-NNNN (per-account device-local sequence, never resets).
  - Client snapshot stored inline at creation time.
  - Status tracking: draft → sent → accepted / declined / expired.
  - Only drafts can be edited or deleted.
  - AsyncStorage persistence with Supabase-compatible record shape.
- [x] GST-aware invoice management (mobile-local): create, edit, delete (drafts), finalize, cancel, convert from quotation, list with search, detail view.
  - Three document types: Tax Invoice, Bill of Supply, Non-GST Invoice.
  - Three GST registration statuses: Regular, Composition, Unregistered.
  - Per-item supply treatment: taxable, exempt, non-GST.
  - CGST + SGST (intra-state) and IGST (inter-state) calculation.
  - 12 permitted GST rates (0% to 28%).
  - Financial-year-aware invoice numbering: INV-YYYY-YY-NNNN.
  - Sequence stored as JSON map per financial year in the authenticated account namespace.
  - Statutory numbers allocated only on finalization; never reused (including cancelled).
  - Finalized and cancelled invoices are immutable.
  - Quotation conversion: source quotation preserved; invoice items pre-populated with default 18% rate for user review.
  - GSTIN structural validation (format only; no checksum or GSTN lookup).
  - HSN/SAC code format validation (4–8 digits; no master-list lookup).
  - Place-of-supply state picker covering all 37 GST state/UT codes.
  - Live CGST+SGST / IGST tax breakdown in item form and document summary.
  - In-app disclaimer on every finalized invoice: local numbering only, CA review required.
- [x] Automated tests (historical mobile record): 337 tests across 6 suites (3 invoice + 3 quotation), all passing.
- [x] TypeScript strict mode: zero errors (historical record).
- [x] ESLint: zero errors, zero warnings (historical record).

**Important clarification:** mobile-local invoice finalization/numbering does **not** mean backend issuance/finalization/statutory number allocation is supported. Backend invoice issuance/finalization remains disabled.

## Financial / GST caveats (preserved)

**Invoice numbering**
- Mobile-local numbering is device/account-local implementation behavior and is not backend statutory issuance.
- Backend transactional account/financial-year allocation exists only where explicitly implemented for non-issuance flows; backend invoice issuance/finalization remains disabled until authoritative financial calculations and policy are approved.

**GST scope and limitations (draft-only release)**
- Composition levy rates (1%/2%/6%) are not calculated; tax is recorded as 0 for composition dealers in V1.
- Mixed supply tax treatment is not modelled.
- Reverse charge, e-way bill, e-invoicing (IRN/QR), ITC eligibility not implemented.
- UTGST vs SGST for union territories not differentiated.
- HSN/SAC codes are free-text; not validated against the official master list.
- Place-of-supply defaulting rules for services are not modelled.
- Zero-rated exports and SEZ supplies are not modelled.

**Supplier profile**
- `DEFAULT_SUPPLIER` in `documents.tsx` is a hard-coded placeholder with `stateCode: null`. All invoices therefore default to inter-state (IGST).
- A business-profile screen/store is required before inter/intra-state determination is reliable.

## Upcoming milestones (active)

1. ~~Foundation and design system.~~ ✓
2. Authentication and business onboarding — mobile auth/bootstrap implemented (Firebase/FastAPI path); live environment configuration and end-to-end verification remain.
3. ~~Client management.~~ ✓
4. ~~Quotations.~~ ✓
5. ~~GST-aware invoice drafts (mobile).~~ ✓ (backend issuance/finalization still disabled)
6. PDF generation and sharing.
7. Payment tracking and dashboard.
8. Security testing and deployment hardening.
9. AI writing assistance.
10. Play Store preparation.

## Important decisions
- Online-only V1.
- No payment gateway initially.
- No offline synchronization initially.
- AI comes after the core document workflow.
- Invoices remain draft-based in this release; statutory invoice issuance/finalization is not implemented.
- The existing mobile code documents JavaScript `Math.round`-based rounding. This is not treated as an approved backend statutory issuance contract.
- Quotation numbers use a global counter (not per-year) in V1 for simplicity (historical mobile-local implementation).
- Invoice numbers use a per-financial-year counter stored as a JSON map (historical mobile-local implementation).
- Finalized and cancelled invoices are immutable; drafts are fully editable.
- Cancelled invoice numbers are permanently retired; never reused.

## Historical / reference (not active architecture)

The following records are preserved for project history. They are **not** the active runtime architecture and must not be treated as current pending setup for the Firebase/FastAPI/MongoDB backend.

### Historical: Supabase backend foundation/migration exploration (Phase 9 batches)
- Added Supabase migrations for business accounts/profiles, clients, quotations and quotation items, migration tracking, closure jobs and operation idempotency.
- Added account-scoped bootstrap/recovery, profile read/update, client CRUD/archive, quotation read/create/update/status-transition RPCs, tenant RLS, explicit grants, version checks, protected Auth detachment and transactional account/year quotation numbering.
- Quotation inputs were validated as decimal strings and caller-supplied totals were rejected. Totals remained unset, and sending blocked, until server rounding contract was approved and implemented.
- Added pgTAP tests for RLS, RPC authorization, bootstrap/profile/client/quotation behavior, rollback, lifecycle, optimistic versions and concurrent numbering. At the end of Batch 2, PostgreSQL tests had not yet been executed.
- Batch 2 verification: `npm test -- --runInBand` passed (11 suites, 398 tests); `npx tsc --noEmit`, `npx expo lint` and `git diff --check` passed. Static migration transaction, delimiter, required-contract and pgTAP plan-count checks passed.
- Batch 3 added invoice schema, tenant RLS, explicit grants, immutable issued snapshots, lifecycle events, transactional account/year sequence allocation path, idempotent draft CRUD, finalization/cancellation RPCs, recovery, decimal-string validation and pgTAP coverage including an independent-session concurrency test.
- Server finalization intentionally raised `FINANCIAL_RULES_NOT_CONFIGURED` before sequence allocation in that Supabase path. Exact server GST rounding/allocation policy remained unresolved; client-supplied totals were not accepted.
- Batch 4 established an isolated local PostgreSQL 16.16 test database with minimal Supabase Auth schema/role compatibility layer, pgcrypto, pgTAP and dblink. All three migrations applied in order. All five database test files passed: **160/160 pgTAP assertions**, including independent-session quotation and invoice numbering tests. This validated PostgreSQL behavior against the compatibility harness, not a running Supabase Auth service or production project.
- Real database validation fixed PostgreSQL `substring` syntax in the foundation and core migrations, declared the missing quotation-update item ID variable, corrected an archived-client assertion's setup order and a foundation privilege check's test role. The invoice test calculator handled both non-GST fixtures without introducing GST rounding behavior.
- Security catalog checks confirmed all 14 public tables had RLS enabled and forced, no SECURITY DEFINER routine lacked a fixed search path, the Auth-user FK was `ON DELETE RESTRICT`, only the closure worker could execute controlled Auth detachment, and authenticated/service roles lacked direct invoice writes/reads.
- Batch 4 verification: `npm test -- --runInBand` passed (11 suites, 398 tests); `npx tsc --noEmit`, `npx expo lint`, `git diff --check`, all migrations, and all pgTAP tests passed.
- Server invoice finalization remained intentionally blocked by `FINANCIAL_RULES_NOT_CONFIGURED` until authoritative financial and GST rounding rules were approved and implemented.

### Historical: Supabase mobile auth/bootstrap experiment notes
- Batch 5 added a lazy singleton Supabase client using only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`, PKCE auth, email/password sign-up and sign-in, session restoration, local sign-out and an email-confirmation callback. No service-role key or credential was stored in the application.
- Native Supabase sessions used Expo SecureStore. Large serialized sessions were stored as versioned SecureStore chunks and committed through a metadata pointer. Web used browser `localStorage` persistence (not equivalent to native secure storage).
- Expo Router protected route groups required an authenticated, bootstrapped session for existing app tabs. Existing screens were moved into the protected `(app)` group without changing their business workflows. Settings exposed sign-out.
- Authenticated startup checked the account-scoped `get_business_profile` RPC before using the existing local profile. New accounts bootstrapped through `bootstrap_business_account(p_request_id, p_profile_payload)` with only six allowlisted fields and a persisted per-user idempotency UUID. Recovery used `recover_business_account_bootstrap`; an existing remote profile was never overwritten by local profile data.
- Business-profile onboarding reused the existing form and AsyncStorage helper. Settings loaded the server profile as authoritative and synchronized it into the local cache used by invoice workflows. Settings saved edits through the version-checked, idempotent `update_business_profile` RPC. A stale-version conflict refreshed the cache and required an explicit second save. Client, quotation and invoice persistence remained local and unchanged; no document migration or cloud cutover was performed.
- Batch 5 verification: full Jest suite passed (**14 suites, 410 tests**); `npx tsc --noEmit`, `npx expo lint` and `git diff --check` passed. Tests mocked Supabase and secure storage; live authentication was not tested.
- Batch 6 verification: targeted auth-service and business-profile storage tests passed (**2 suites, 19 tests**); `npx tsc --noEmit`, `npx expo lint` and `git diff --check` passed. Live Supabase profile update/RLS behavior was not tested.
- `npx expo export --platform web` completed successfully. A browser check with Expo dotenv loading disabled showed the sign-in screen at `/` and redirected a direct unauthenticated `/documents` visit back to `/auth/sign-in`.
- Manual setup remained for that Supabase experiment (dedicated Supabase dev project, env vars, migrations, email/password auth, callback URLs). No project credentials were provided or used.
- `npx expo-doctor` passed 19/20 checks and reported five version mismatches already present in the starting manifest: `@expo/ui`, `expo`, `expo-router`, `react-native-worklets` and `jest-expo`. They were not changed as unrelated SDK updates. `npm audit --omit=dev` reported three moderate `minimatch` advisories in the Expo fingerprint dependency path; the suggested forced fix would downgrade Expo to SDK 52, so no automatic fix was applied.

### Historical: Neon migration investigation (2026-12-18) — NO-GO for MVP
- Keep the then-current Supabase-backed app for the 23 December MVP. Do not replace authentication or database access with Neon until the native Better Auth contract is verified. This was a migration decision only; no Neon project or application configuration was changed.
- The standalone Better Auth Expo integration documents both `expoClient()` and a server-side `expo()` plugin. The plugin maps Expo's `expo-origin` header into the origin checked by Better Auth and attaches response cookies to trusted native deep-link redirects. Neon Managed Better Auth exposes only its documented plugin subset and does not allow installing/configuring arbitrary Better Auth plugins; Expo is not in that subset.
- Neon documents its JWT plugin and Data API bearer-token flow through Neon SDK methods. However, the supported Neon SDK client adapters do not include Better Auth's Expo client plugin, and no verified test showed that a standalone Better Auth `expoClient()` can obtain and persist the Managed Auth JWT and use it for Data API requests on Android. Treated as unverified, not a supported integration.
- The Neon Supabase adapter is not a drop-in replacement: `setSession()` is unimplemented, `exchangeCodeForSession(code)` ignores the code, refresh controls are no-ops, and the adapter conflicts with Better Auth's custom fetch/plugin integration. Do not use it for the PKCE/email-confirmation flow.
- Self-hosted Better Auth could provide the required Expo server plugin, but would add a separately operated auth service, email delivery, secret management, and a custom JWT/Data API integration. That path was not verified and not the lowest-risk option for the MVP deadline.
- Minimum proof before reconsidering Neon: a documented or vendor-confirmed Expo integration for Managed Auth (including native email-confirmation callback and SecureStore persistence), plus an isolated development-branch Android test that signs in, restores after process restart, retrieves a current Managed Auth JWT, and successfully invokes a tenant-isolated Data API/RPC request. The test must demonstrate the existing idempotency, RLS/ownership and atomic-operation guarantees without service-role credentials or policy weakening.
- If that proof becomes available, first add a new Neon-specific migration for the `auth.users` foreign-key incompatibility and update only the auth client/service and provider tests. Keep the existing `auth.uid()`/`authenticated` RLS contract, account bootstrap and invoice RPC/idempotency logic intact; validate all database migrations and pgTAP suites locally before any separately approved development branch validation. Never apply migrations to production as part of this work.

## Release Readiness Verification (2026-12-26)

- **Lint & Typecheck:** Fixed remaining ESLint warnings (`import/no-duplicates` in `src/app/(app)/documents.tsx`, `react-hooks/exhaustive-deps` in `src/features/business-profile/business-profile-screen.tsx`). `npx tsc --noEmit` passed (0 errors); `npx expo lint` passed (0 errors, 0 warnings); `npx expo-doctor` passed (20/20 checks).
- **Frontend Tests:** `npm test -- --no-coverage` → **23 suites passed, 395 passed, 0 failed**.
- **Backend Tests:** `cd backend && .venv/bin/pytest -q` → **87 passed, 13 skipped, 1 warning** (the 13 skipped tests are opt-in real-MongoDB integration tests requiring `MONGODB_TEST_URI` and `MONGODB_TEST_DATABASE`; warning is the pre-existing Starlette/httpx `TestClient` deprecation).
- **Web / PWA Export:** `npx expo export --platform web` passed cleanly (`dist/`).
- **Remaining deployment steps (require user authorization / environment secrets):** Configure production `MONGODB_URI`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_PATH`, and `ALLOWED_ORIGINS` on Render (`backend/render.yaml`), configure production `EXPO_PUBLIC_*` env vars, and deploy.
