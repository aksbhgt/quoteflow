# Changelog

All notable project changes are recorded here.

## 2026-12-29 — Release-readiness audit

### Fixed
- New accounts were blocked at "Account setup needs attention" (403 `ACCOUNT_NOT_FOUND` not handled).
- Quotation to invoice conversion failed for composition/unregistered businesses and dropped the quotation-level discount.
- Retried creates could produce duplicate records; idempotency key and body are now reused after network/5xx failures.
- A failed "mark as sent" after a successful quotation save is now reported as saved but not finalised.
- Editing a document no longer loses the snapshot of a deleted client.
- Backend finalisation enforces the document type allowed for the GST registration status.
- Deleting a numbered invoice now writes an audit record.
- PDF notes/terms keep line breaks.
- TypeScript errors, stale tests, out-of-sync lockfile and a high-severity `node-forge` advisory.

### Removed (requested)
- Corner glow backgrounds, business-card tilt/sheen animation. The sliding Quotations/Invoices underline and the navbar sliding indicator are unchanged.

## 2026-12-13 (session 2)

### Added — GST-aware Invoice Management

**Types and data model** (`src/features/invoices/types.ts`)
- `GSTRegistrationStatus`: `regular | composition | unregistered`.
- `SupplyTreatment`: `taxable | exempt | non_gst`.
- `InvoiceDocumentType`: `tax_invoice | bill_of_supply | non_gst_invoice`.
- `SupplierSnapshot`: name, businessName, GSTIN, address, stateCode — stored inline.
- `InvoiceItem`: full computed line item with `taxableValue`, `taxAmount`, `cgst`, `sgst`, `igst`, `lineTotal`.
- `InvoiceItemFormData`: raw string inputs for the item form.
- `InvoiceTaxSummary`: document-level aggregated tax totals.
- `Invoice`: full invoice record with `invoiceNumber` (null until finalized), `financialYear`, `status`, `isInterState`, `sourceQuotationId`.
- `InvoiceFormData`: raw form data before validation.
- `INDIA_STATE_CODES`: 37 GST state/UT codes with names.
- `PERMITTED_GST_RATES`: 12 permitted rates (0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28).
- Monetary rounding policy, CA-review assumptions, and production Supabase RPC requirement documented inline.

**GST calculation engine** (`src/features/invoices/gst-calculations.ts`)
- `determineIsInterState`: compares supplier state code to place of supply; null/empty → conservative inter-state.
- `calcItemTaxableValue`: `round2(qty × rate × (1 − disc/100))`.
- `calcItemTax`: CGST+SGST (intra-state) or IGST (inter-state); zero for exempt/non-GST supplies.
- `calcInvoiceItem`: builds a full `InvoiceItem` from form data.
- `calcInvoiceTotals`: aggregates item fields into `InvoiceTaxSummary` with `round2` on each total.
- `calcLiveInvoiceSummary`: live preview from raw form items.

**Validation** (`src/features/invoices/validation.ts`)
- `validateGSTIN`: structural regex + state-code lookup (format only; no checksum or GSTN API).
- `stateCodeFromGSTIN`: extracts two-digit state code from a valid GSTIN.
- `validateHSNSAC`: 4–8 numeric digits; empty is valid (optional field).
- `validateStateCode`: must be in `INDIA_STATE_CODES`.
- `validateGSTRate`: must be a `PERMITTED_GST_RATES` member.
- `permittedDocumentTypes`: returns permitted types for a given registration status.
- `validateDocumentTypeEligibility`: enforces regular/composition/unregistered rules.
- `validateInvoiceItem`: all numeric fields, supply treatment vs document type, GST rate for treatment.
- `validateInvoiceForm`: full form validation including notes/terms length.
- `isInvoiceFormValid`, `firstInvoiceFormError` helpers.

**Storage** (`src/features/invoices/invoice-storage.ts`)
- AsyncStorage keys: `@quoteflow/invoices`, `@quoteflow/invoice_sequence` (JSON map).
- `createInvoice`, `updateInvoice`, `deleteInvoice`, `getInvoices`, `getInvoiceById`.
- `finalizeInvoice`: allocates `INV-YYYY-YY-NNNN` number atomically; makes invoice immutable.
- `cancelInvoice`: sets status to `cancelled`; retains number permanently; rejects drafts.
- `convertQuotationToInvoice`: creates draft from quotation without modifying source; sets `sourceQuotationId`; defaults GST rate to 18% for user review.
- `financialYearForDate`, `currentFinancialYear`, `getSequenceMap`.
- `InvoiceValidationError`, `InvoiceNotFoundError`, `InvoiceImmutableError`, `InvoiceCancelledError`.
- Sequence corruption guard: malformed/negative/NaN values reset to 0.
- Documented: local numbering is not safe for multi-device statutory invoicing; Supabase RPC spec provided.

**UI components**
- `InvoiceItemForm` (`src/features/invoices/invoice-item-form.tsx`): modal sheet for a single line item — supply treatment chips, GST rate horizontal scroll picker, live CGST+SGST/IGST breakdown preview.
- `InvoiceForm` (`src/features/invoices/invoice-form.tsx`): full invoice form — document type radio selector (filtered by registration status), place-of-supply state picker modal (all 37 codes), client chip selector, line items with GST meta, live tax summary (CGST+SGST or IGST), notes and terms fields.

**Invoice screen** (`src/app/documents.tsx`)
- Replaced single-tab Quotations screen with a Quotations | Invoices tab switcher.
- Quotations tab: behaviour unchanged.
- Invoices tab: list with search (number/client/status/document type), empty state, invoice cards.
- Invoice detail: client snapshot, supply details (place, intra/inter, FY), line items with GST breakdown per item, full tax summary, notes/terms, in-app disclaimer.
- Create invoice via `InvoiceForm`.
- Convert from quotation: picker modal listing all quotations; creates draft with defaults.
- Edit draft, delete draft.
- Finalize with confirmation Alert (includes statutory limitation warning).
- Cancel finalized invoice with confirmation Alert (number retired permanently).

**Tests** (`src/features/invoices/__tests__/`)
- `gst-calculations-test.ts`: 52 tests — `determineIsInterState`, `calcItemTaxableValue`, `calcItemTax` (taxable/exempt/non-GST × intra/inter), `calcInvoiceItem`, `calcInvoiceTotals`, `calcLiveInvoiceSummary`, rounding boundaries.
- `validation-test.ts`: 82 tests — GSTIN structural validation, HSN/SAC, state codes, GST rates, document type eligibility, item validation (all fields), form validation, `isInvoiceFormValid`, `firstInvoiceFormError`.
- `invoice-storage-test.ts`: 77 tests — `financialYearForDate`, CRUD, immutability, finalization (number format/sequence/immutability), cancellation, number-never-reused, sequence corruption guard, financial-year transitions, quotation conversion, `getSequenceMap`.
- **211 new tests. 337 total across 6 suites, all passing.**

### Changed
- `src/app/documents.tsx`: replaced Quotations-only screen with combined Quotations | Invoices tabbed screen.

---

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
