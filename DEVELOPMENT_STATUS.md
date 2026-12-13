# QuoteFlow — Development Status

## Current milestone: GST-aware Invoice Management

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
- [x] GST-aware invoice management: create, edit, delete (drafts), finalize, cancel, convert from quotation, list with search, detail view.
  - Three document types: Tax Invoice, Bill of Supply, Non-GST Invoice.
  - Three GST registration statuses: Regular, Composition, Unregistered.
  - Per-item supply treatment: taxable, exempt, non-GST.
  - CGST + SGST (intra-state) and IGST (inter-state) calculation.
  - 12 permitted GST rates (0% to 28%).
  - Financial-year-aware invoice numbering: INV-YYYY-YY-NNNN.
  - Sequence stored as JSON map per financial year at `@quoteflow/invoice_sequence`.
  - Statutory numbers allocated only on finalization; never reused (including cancelled).
  - Finalized and cancelled invoices are immutable.
  - Quotation conversion: source quotation preserved; invoice items pre-populated with default 18% rate for user review.
  - GSTIN structural validation (format only; no checksum or GSTN lookup).
  - HSN/SAC code format validation (4–8 digits; no master-list lookup).
  - Place-of-supply state picker covering all 37 GST state/UT codes.
  - Live CGST+SGST / IGST tax breakdown in item form and document summary.
  - In-app disclaimer on every finalized invoice: local numbering only, CA review required.
- [x] Automated tests: 337 tests across 6 suites (3 invoice + 3 quotation), all passing.
- [x] TypeScript strict mode: zero errors.
- [x] ESLint: zero errors, zero warnings.

### Known limitations (documented, not bugs)

**Invoice numbering**
- AsyncStorage sequence is device-local. Not safe for statutory GST invoicing across
  multiple devices or users. Production requires a Supabase transactional RPC with
  an advisory lock on the `(user_id, financial_year)` sequence row. See `types.ts`
  header for the full specification.

**GST rules requiring CA review before public release**
- Composition levy rates (1%/2%/6%) are not calculated; tax is recorded as 0 for
  composition dealers in V1.
- Mixed supply tax treatment is not modelled.
- Reverse charge, e-way bill, e-invoicing (IRN/QR), ITC eligibility not implemented.
- UTGST vs SGST for union territories not differentiated.
- HSN/SAC codes are free-text; not validated against the official master list.
- Place-of-supply defaulting rules for services are not modelled.
- Zero-rated exports and SEZ supplies are not modelled.

**Supplier profile**
- `DEFAULT_SUPPLIER` in `documents.tsx` is a hard-coded placeholder with
  `stateCode: null`. All invoices therefore default to inter-state (IGST).
  A business-profile screen/store is required before inter/intra-state
  determination is reliable.

## Upcoming milestones

1. ~~Foundation and design system.~~ ✓
2. Authentication and business onboarding (includes supplier profile screen).
3. ~~Client management.~~ ✓
4. ~~Quotations.~~ ✓
5. ~~GST-aware invoices and finalization.~~ ✓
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
- CA review required before GST invoice features are used for statutory filing.
- Monetary rounding: half-up to 2 decimal places (Math.round(v × 100) / 100).
  Maps to PostgreSQL NUMERIC(15,2) without unit conversion.
- Quotation numbers use a global counter (not per-year) in V1 for simplicity.
  The counter value seeds the Supabase sequence during migration.
- Invoice numbers use a per-financial-year counter stored as a JSON map.
  The map seeds the Supabase sequence during migration.
- Finalized and cancelled invoices are immutable; drafts are fully editable.
- Cancelled invoice numbers are permanently retired; never reused.
