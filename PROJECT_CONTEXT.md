# QuoteFlow — Project Context

## Product
QuoteFlow is an Android-first SaaS application for Indian freelancers, independent professionals and small service businesses.

Its purpose is to make creating quotations, invoices and tracking payments fast, simple and professional.

## Target users
- Freelancers
- Electricians and technicians
- Photographers and designers
- Consultants
- Small service providers

## Technology
- React Native
- Expo SDK 58
- TypeScript
- Expo Router
- Supabase Auth
- Supabase PostgreSQL
- Supabase Edge Functions
- Expo SecureStore
- Expo Print and Sharing
- React Native Reanimated

## Core features
1. Authentication and account management.
2. Business profile and GST registration details.
3. Client management.
4. Quotation creation, editing and PDF export.
5. Quotation-to-invoice conversion.
6. GST-aware invoice creation.
7. Bill of Supply and non-GST documents.
8. PDF generation and sharing.
9. Manual payment recording and payment history.
10. Dashboard and document history.
11. Light and dark themes.
12. Optional AI writing assistance.

## Financial rules
- Store monetary values using PostgreSQL NUMERIC.
- Perform financial calculations on the server.
- Use transactional database functions for critical writes.
- Allocate invoice numbers only during successful finalization.
- Use separate quotation and invoice numbering.
- Use financial-year-aware invoice numbering.
- Never reuse an issued invoice number.
- Finalized invoices cannot be edited or deleted.
- Preserve payment history; use reversals or adjustments to correct mistakes.
- Quotations do not consume statutory invoice numbers.

## GST model
Business registration status:
- Regular GST
- Composition
- Unregistered

Supply treatment:
- Taxable
- Exempt
- Non-GST

Support applicable Tax Invoices, Bills of Supply and non-GST documents.
GST calculations and document rules require CA review before public release.

## V1 boundaries
- Internet required for saved operations.
- No offline synchronization initially.
- Manual payment recording only.
- No payment gateway initially.
- AI is introduced after the core document workflow.
- AI only assists with descriptions, terms and reminder wording.
- AI never calculates taxes or modifies financial records.

## Design identity
Design direction: Tactile Ledger.

Visual principles:
- Premium, minimal and professional.
- Editorial layouts inspired by high-quality business stationery.
- Warm paper surfaces and strong ink contrast.
- Restrained terracotta accent.
- Thin borders and controlled geometry.
- Material 3 interaction patterns.
- No unnecessary gradients, decorative animations or generic dashboard cards.
- Indian currency formatting, GSTIN and HSN/SAC terminology.

## Security
- Row Level Security on every user-owned table.
- Every record must be scoped to its authenticated owner.
- Never expose Supabase service-role keys in the app.
- Keep AI provider keys in Edge Function secrets.
- Validate all inputs on the server.
- Verify authentication in protected Edge Functions.
- Use transactional RPCs for financial operations.
- Support account deletion and data privacy requirements.

## Development rules
- Inspect existing code before modifying it.
- Prefer small, maintainable modules.
- Do not introduce unnecessary dependencies.
- Never silently change financial records.
- Test authentication, ownership, concurrency and financial calculations.
- Keep documentation updated as decisions change.
