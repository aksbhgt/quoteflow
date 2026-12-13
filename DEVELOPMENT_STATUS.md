# QuoteFlow — Development Status

## Current milestone: Client and Quotation Management

### Completed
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
  - Quotation numbering: QTN-YYYY-NNNN (global sequence, never resets).
  - Client snapshot stored inline at creation time.
  - Status tracking: draft → sent → accepted / declined / expired.
  - Only drafts can be edited or deleted.
  - AsyncStorage persistence with Supabase-compatible record shape.
- [x] Automated tests: 96 tests across 3 suites (calculations, formatting/validation, storage).
- [x] TypeScript strict mode: zero errors.
- [x] ESLint: zero errors, zero warnings.

### Known issues
- None at this milestone.

## Upcoming milestones

1. ~~Foundation and design system.~~ ✓
2. Authentication and business onboarding.
3. ~~Client management.~~ ✓
4. ~~Quotations.~~ ✓
5. GST-aware invoices and finalization.
6. PDF generation and sharing.
7. Payment tracking and dashboard.
8. Security testing and deployment.
9. AI writing assistance.
10. Play Store preparation.

## Important decisions
- Online-only V1.
- No payment gateway initially.
- No offline synchronization initially.
- AI comes after the core document workflow.
- CA review required before GST invoice features are released publicly.
- Monetary rounding: half-up to 2 decimal places (Math.round(v × 100) / 100).
  Maps to PostgreSQL NUMERIC(15,2) without unit conversion.
- Quotation numbers use a global counter (not per-year) in V1 for simplicity.
  The counter value seeds the Supabase sequence during migration.
- Finalized invoices (future milestone) will be immutable; quotations remain
  editable while in draft status.
