# Changelog

All notable project changes are recorded here.

## 2026-12-13

### Added — Quotation Management

**Types and data model** (`src/features/quotations/types.ts`)
- `Quotation`, `QuotationItem`, `QuotationFormData`, `QuotationItemFormData`, `ClientSnapshot` types.
- `QuotationStatus` enum: `draft | sent | accepted | declined | expired`.
- Monetary rounding policy documented inline: half-up to 2 decimal places.
- Record shape intentionally compatible with the planned Supabase `documents` table.

**INR formatting** (`src/features/quotations/formatting.ts`)
- `formatINR`: Indian number grouping (₹1,23,456.00), always 2dp, handles negatives and non-finite inputs.
- `formatPercent`: strips trailing decimal zeros.

**Calculation engine** (`src/features/quotations/calculations.ts`)
- `round2`: half-up rounding to 2dp.
- `calcItemTotal`: quantity × rate × (1 − discount%), rounded.
- `calcQuotationTotals`: subtotal, discount amount, grand total from item list.
- `calcTotalsFromRaw`: convenience wrapper for unvalidated form inputs.

**Validation** (`src/features/quotations/validation.ts`)
- `validateQuotationItem`: validates description, quantity, unit rate, discount — catches empty, negative, non-finite, non-numeric, and out-of-range values.
- `validateQuotationForm`: validates full form including item list presence and quotation-level discount.
- `isQuotationFormValid`, `parseFinitePositive` helpers.

**Storage** (`src/features/quotations/quotation-storage.ts`)
- `createQuotation`, `updateQuotation`, `deleteQuotation`, `getQuotations`, `getQuotationById`, `updateQuotationStatus`, `getSequenceNumber`.
- Quotation numbering: `QTN-YYYY-NNNN`, global counter stored at `@quoteflow/quotation_sequence`.
- `QuotationValidationError`, `QuotationNotFoundError`, `QuotationImmutableError` error types.
- Only drafts may be edited or deleted.

**UI components**
- `QuotationLineItemForm` (`src/features/quotations/quotation-line-item-form.tsx`): modal sheet for adding/editing a single line item with live item total preview.
- `QuotationForm` (`src/features/quotations/quotation-form.tsx`): full quotation form — horizontal client chip selector, item list with inline add/edit/remove, quotation-level discount field, live subtotal/discount/grand-total summary, notes field with character counter.

**Quotations screen** (`src/app/documents.tsx`)
- Replaced placeholder with full quotations management screen.
- List view with search (by number, client name, status) and empty state.
- Quotation cards showing number, status badge, grand total, client, and date.
- Detail view: client snapshot, itemised line items, totals breakdown, notes.
- Edit and delete actions restricted to drafts.
- Status badge colours for all five statuses.

**Tests** (`src/features/quotations/__tests__/`)
- `calculations-test.ts`: 23 tests — `round2`, `calcItemTotal`, `calcQuotationTotals`, `calcTotalsFromRaw`.
- `formatting-validation-test.ts`: 53 tests — `formatINR`, `formatPercent`, `parseFinitePositive`, `validateQuotationItem`, `validateQuotationForm`.
- `quotation-storage-test.ts`: 20 tests — CRUD, numbering sequence, error types, immutability.
- **96 tests, all passing.**

### Added — Test infrastructure
- `jest-expo` preset with Jest 30 installed as dev dependency.
- `moduleNameMapper` for `@/` path alias and AsyncStorage native mock.
- `test` script added to `package.json`.
- `"types": ["jest"]` added to `tsconfig.json`.

### Fixed — Pre-existing lint issues
- `src/components/app-tabs.web.tsx`: removed unused `Colors` import and `colors` variable.
- `src/features/clients/client-form.tsx`: escaped apostrophe in JSX as `&apos;`.
- `src/app/clients.tsx`: suppressed `react-hooks/set-state-in-effect` with inline comment.

---

## 2026-12-12

### Added
- Initial Expo SDK 58 application.
- Expo Router and TypeScript foundation.
- Product context documentation.
- Architecture documentation.
- Development status tracking.
