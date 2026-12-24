# QuoteFlow — Development Status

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
- **Latest verified backend test result (recorded):** **54 passed, 0 skipped, 1 warning** (real MongoDB Atlas integration enabled; isolated test database). Warning: existing Starlette/httpx TestClient deprecation.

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
- Account-closure workflow/retention policy (currently blocking-only; no closure endpoint).
- Broader release/docs cleanup and operational runbooks.

### Known limitations
- **Backend invoice issuance/finalization disabled:** backend invoice APIs are draft-only. No backend statutory invoice numbering/allocation, finalization, issuance, or cancellation issuance workflow is supported. Mobile-local finalization/numbering behavior (if present in app flows) is **not** backend issuance support.
- **Transaction deployment requirement:** full backend atomicity requires transaction-capable MongoDB (replica set/mongos). Non-transaction deployments return `503 TRANSACTIONS_UNSUPPORTED` for guarded mutations.
- **Real integration tests are opt-in:** must run only against an explicitly configured isolated test database (`MONGODB_TEST_URI` / `MONGODB_TEST_DATABASE`), never production.
- **Account closure:** closed-account blocking is enforced; no closure API endpoint, no retention policy, no automatic purge/deletion of financial records.
- **GST/financial caution:** CA review is required before any GST/statutory invoice use. Server-side GST rounding/allocation rules are not approved/implemented for issuance.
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
- Real-Mongo integration tests (opt-in, isolated test DB only) are implemented in `backend/tests/test_real_mongo_integration.py` and cover transaction commit/rollback, concurrent same-idempotency-key behavior, real API tenant isolation, idempotent replay/conflict, concurrent identical API create requests, and closed-account access/bootstrap denial.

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
- **Implementation note:** there is currently no account-closure API endpoint; tests use the existing account `status` mechanism in isolated fixtures to validate the enforced behavior and non-deletion invariants.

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

**GST rules requiring CA review before public release**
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
- CA review required before GST invoice features are used for statutory filing.
- The existing mobile code documents JavaScript `Math.round`-based rounding. This is not treated as an approved PostgreSQL/Mongo issuance contract; server rounding stages and odd-paise GST allocation remain blocked pending product/CA approval.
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
