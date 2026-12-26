# QuoteFlow — Project Context

## Product
QuoteFlow is an Android-first business app for Indian freelancers, independent professionals, and small service businesses.

Its purpose is to make creating quotations, invoices, and tracking payments fast, simple, and professional.

## Target users
- Freelancers
- Electricians and technicians
- Photographers and designers
- Consultants
- Small service providers

## Current technology (active)
- React Native
- Expo (SDK 58) + Expo Router
- TypeScript
- Firebase Authentication (mobile sign-in)
- FastAPI backend (Python)
- MongoDB Atlas (backend data store)
- Firebase Admin SDK (backend token verification)
- Expo SecureStore / local storage (as used by app flows)
- Expo Print and Sharing
- React Native Reanimated

## Core features (product scope)
1. Authentication and account bootstrap.
2. Business profile and GST registration details.
3. Client management.
4. Quotation creation, editing, and PDF export/sharing.
5. Quotation-to-invoice draft conversion flow.
6. GST-aware invoice draft creation.
7. Bill of Supply and non-GST document support (where enabled).
8. PDF generation and sharing.
9. Manual payment recording and payment history (planned/partial by milestone).
10. Dashboard and document history.
11. Light and dark themes.
12. Optional AI writing assistance (future, after core workflow).

## Financial and integrity rules
- Monetary values must be handled carefully; server-side validation/calculation rules must be explicit before statutory/finalization features are enabled.
- Critical writes must be idempotent and concurrency-safe.
- Invoice numbering/finalization must only happen through approved, atomic server rules.
- Never silently overwrite or delete financial records.
- Finalized invoices (when/if issuance is enabled) must be immutable.
- Issued invoice numbers must never be reused.
- Quotations do not consume statutory invoice numbers.
- Draft invoices are not tax invoices and must be clearly labeled as drafts.

## GST model (domain context)
Business registration status:
- Regular GST
- Composition
- Unregistered

Supply treatment:
- Taxable
- Exempt
- Non-GST

Invoices are draft-based in the current release; statutory invoice issuance/finalization is not implemented.

## V1 boundaries
- Internet required for backend-synced operations.
- No offline synchronization initially.
- Manual payment recording only.
- No payment gateway initially.
- AI is introduced after the core document workflow.
- AI only assists with descriptions, terms, and reminder wording.
- AI never calculates taxes or modifies financial records.

## Security principles
- Backend authorization is based on verified Firebase identity, not client-supplied user/account IDs.
- Tenant ownership must be enforced on every protected resource.
- Closed accounts cannot access protected endpoints or bootstrap/reactivate.
- No Firebase service-account credentials or secrets in the mobile app.
- No automatic financial-record deletion/purge for account closure.
- Real integration tests must use isolated test databases only.

## Development rules
- Inspect existing code before modifying it.
- Prefer small, maintainable modules.
- Do not introduce unnecessary dependencies.
- Never silently change financial records.
- Test authentication, ownership, concurrency, and financial calculations.
- Keep documentation updated as decisions change.

## Legacy/reference (historical)
Earlier planning explored a Supabase (Auth/Postgres/RLS/RPC/Edge Functions) architecture and Neon migration options. Those notes may remain in project history/docs for reference, but they are not the active runtime architecture. Any future migration requires explicit verification and an approved plan.
