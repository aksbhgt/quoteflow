/**
 * Invoice Management — Type Definitions
 *
 * ═══════════════════════════════════════════════════════════════
 * MONETARY ROUNDING POLICY
 * ═══════════════════════════════════════════════════════════════
 * Identical to the quotation rounding policy (see quotations/types.ts):
 *   round2(x) = Math.round(x * 100) / 100  — half-up to 2 decimal places.
 *
 * Applied at:
 *   1. taxableValue per item  = round2(quantity × unitRate × (1 − disc%/100))
 *   2. taxAmount per item     = round2(taxableValue × gstRate / 100)
 *   3. cgst = sgst            = round2(taxAmount / 2)   [intra-state]
 *   4. igst                   = taxAmount               [inter-state; already rounded]
 *   5. itemTotal              = round2(taxableValue + taxAmount)
 *   6. Document totals        = round2(sum of item fields)
 *
 * Maps to PostgreSQL NUMERIC(15,2) without unit conversion.
 *
 * ═══════════════════════════════════════════════════════════════
 * CA-REVIEW ASSUMPTIONS (must be verified before public release)
 * ═══════════════════════════════════════════════════════════════
 * A. Inter-state vs intra-state determination uses a simple string
 *    comparison of the supplier's state code and the place-of-supply
 *    state code (first two digits of GSTIN or explicit selection).
 *    Mixed-state supply chains, special economic zones, and exports
 *    are NOT modelled and require CA review.
 *
 * B. Composition dealers cannot issue Tax Invoices. This app enforces
 *    Bill of Supply for composition registrants. Composition levy
 *    calculation (1%/2%/6%) is NOT included in V1; the tax amount field
 *    is left as 0 for composition dealers. CA review required.
 *
 * C. Exempt supplies produce zero tax. Non-GST supplies produce zero
 *    tax and must not appear on a Tax Invoice. This is enforced via
 *    document-type eligibility rules but the full legal list of exempt/
 *    non-GST goods and services is NOT maintained here. CA review required.
 *
 * D. Reverse charge, e-way bill, e-invoicing (IRN/QR), and input tax
 *    credit eligibility are NOT modelled in V1.
 *
 * E. HSN/SAC codes are free-text; the app does not validate against the
 *    official HSN/SAC master list. CA review required.
 *
 * F. Place of supply defaulting rules (e.g. services vs goods, B2B vs B2C)
 *    are not modelled beyond the basic user selection. CA review required.
 *
 * ═══════════════════════════════════════════════════════════════
 * PRODUCTION INVOICE NUMBERING — SUPABASE REQUIREMENT
 * ═══════════════════════════════════════════════════════════════
 * Local AsyncStorage numbering is NOT safe for statutory invoicing in a
 * multi-user or multi-device environment. It cannot prevent duplicate
 * numbers across devices.
 *
 * Production requires a Supabase transactional RPC (SECURITY DEFINER)
 * that:
 *   1. Acquires an advisory lock or uses SELECT … FOR UPDATE on the
 *      document_sequences row for (user_id, financial_year).
 *   2. Increments the counter atomically.
 *   3. Creates the invoice record inside the same transaction.
 *   4. Releases the lock on commit/rollback.
 *
 * The local counter seeds the initial value when migrating to Supabase.
 * No renumbering of existing invoices is required.
 */

// ─── Business and GST registration ──────────────────────────────────────────

/**
 * GST registration status of the business issuing the invoice.
 * Determines which document types are legally permissible.
 */
export type GSTRegistrationStatus =
  | 'regular'       // Registered; issues Tax Invoices for taxable supplies.
  | 'composition'   // Composition scheme; issues Bills of Supply only.
  | 'unregistered'; // Not registered; issues Non-GST Invoice or plain bill.

/**
 * How a supply should be treated for GST purposes.
 * Applies per line item.
 */
export type SupplyTreatment =
  | 'taxable'    // Standard taxable supply; GST applies.
  | 'exempt'     // Exempt from GST; zero tax, can appear on Bill of Supply.
  | 'non_gst';   // Outside GST scope entirely; must NOT appear on Tax Invoice.

/**
 * The legal document type for this invoice.
 * Eligibility depends on GSTRegistrationStatus and SupplyTreatment.
 *
 * Rules enforced (CA review required for edge cases):
 *   Tax Invoice:       regular + all items taxable (or mixed taxable/exempt — ⚠ CA review)
 *   Bill of Supply:    regular (exempt/non-GST items) or composition
 *   Non-GST Invoice:   unregistered, or pure non-GST supply
 */
export type InvoiceDocumentType =
  | 'tax_invoice'
  | 'bill_of_supply'
  | 'non_gst_invoice';

// ─── Supplier profile snapshot ───────────────────────────────────────────────

/**
 * Snapshot of the supplier's (business owner's) details at invoice creation.
 * Stored inline so the invoice is self-contained even if the profile changes.
 */
export type SupplierSnapshot = {
  name: string;
  businessName: string | null;
  gstin: string | null;
  address: string | null;
  /** Two-character state code derived from GSTIN positions 1–2, e.g. "27" for Maharashtra. */
  stateCode: string | null;
};

// ─── Line items ───────────────────────────────────────────────────────────────

/**
 * A single computed line item in a stored invoice.
 * All monetary fields are pre-computed and rounded to 2dp.
 */
export type InvoiceItem = {
  id: string;
  description: string;
  hsnSac: string | null;
  quantity: number;
  unitRate: number;
  discountPercent: number;
  supplyTreatment: SupplyTreatment;
  /**
   * GST rate as a percentage, e.g. 18 for 18%.
   * Zero for exempt and non-GST supplies.
   * ⚠ CA review required: composition levy rates (1%/2%/6%) are
   * recorded here as 0 in V1 since they are charged on turnover, not per supply.
   */
  gstRatePercent: number;
  /** taxableValue = round2(quantity × unitRate × (1 − discountPercent/100)) */
  taxableValue: number;
  /** taxAmount = round2(taxableValue × gstRatePercent / 100); 0 for non-taxable. */
  taxAmount: number;
  /** CGST portion (intra-state only) = round2(taxAmount / 2) */
  cgst: number;
  /** SGST portion (intra-state only) = round2(taxAmount / 2) */
  sgst: number;
  /** IGST (inter-state only) = taxAmount */
  igst: number;
  /** lineTotal = round2(taxableValue + taxAmount) */
  lineTotal: number;
};

/**
 * Raw form data for a single invoice line item.
 * All numeric fields are strings (TextInput values).
 */
export type InvoiceItemFormData = {
  description: string;
  hsnSac: string;
  quantity: string;
  unitRate: string;
  discountPercent: string;
  supplyTreatment: SupplyTreatment;
  gstRatePercent: string;
};

// ─── Tax summary ─────────────────────────────────────────────────────────────

/**
 * Document-level tax totals, all pre-computed and rounded.
 */
export type InvoiceTaxSummary = {
  /** Sum of all item taxableValues. */
  taxableTotal: number;
  /** Sum of all item cgst amounts (intra-state; 0 for inter-state). */
  totalCgst: number;
  /** Sum of all item sgst amounts (intra-state; 0 for inter-state). */
  totalSgst: number;
  /** Sum of all item igst amounts (inter-state; 0 for intra-state). */
  totalIgst: number;
  /** totalCgst + totalSgst + totalIgst */
  totalTax: number;
  /** taxableTotal + totalTax */
  grandTotal: number;
};

// ─── Invoice record ───────────────────────────────────────────────────────────

export type InvoiceStatus =
  | 'draft'       // Editable; no statutory number yet.
  | 'finalized'   // Immutable; statutory number allocated.
  | 'cancelled';  // Voided; number permanently retired, never reused.

/**
 * A complete invoice record.
 * Shape is intentionally compatible with the planned `documents` table.
 *
 * Key invariants:
 *   - invoiceNumber is null until status transitions to 'finalized'.
 *   - Once finalized, no field except status (→ 'cancelled') may change.
 *   - Cancelled invoices retain their invoiceNumber (never reused).
 */
export type Invoice = {
  id: string;
  /** Null for drafts; allocated only on finalization. Format: INV-YYYY-YY-NNNN */
  invoiceNumber: string | null;
  /** Financial year of issue, e.g. "2024-25". Set at finalization time. */
  financialYear: string | null;
  status: InvoiceStatus;
  documentType: InvoiceDocumentType;
  supplierSnapshot: SupplierSnapshot;
  clientId: string | null;
  clientSnapshot: import('../quotations/types').ClientSnapshot | null;
  /**
   * Place of supply: two-digit state code, e.g. "27" for Maharashtra.
   * Determines CGST+SGST (intra) vs IGST (inter).
   */
  placeOfSupply: string;
  /**
   * Whether tax is calculated as IGST (inter-state) or CGST+SGST (intra-state).
   * Derived from supplier stateCode vs placeOfSupply at creation time and stored.
   */
  isInterState: boolean;
  items: InvoiceItem[];
  taxSummary: InvoiceTaxSummary;
  notes: string | null;
  terms: string | null;
  /** If this invoice was converted from a quotation, the quotation ID. */
  sourceQuotationId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
  cancelledAt: string | null;
};

// ─── Form data ────────────────────────────────────────────────────────────────

/**
 * Raw form data for a full invoice before validation.
 */
export type InvoiceFormData = {
  documentType: InvoiceDocumentType;
  clientId: string;
  placeOfSupply: string;
  items: InvoiceItemFormData[];
  notes: string;
  terms: string;
};

// ─── Indian state codes ───────────────────────────────────────────────────────

/**
 * GST state codes for India (first two digits of GSTIN).
 * Used for place-of-supply selection and intra/inter-state determination.
 * ⚠ CA review: Union Territories and special cases (96, 97, 99) may require
 * different treatment for UTGST vs SGST.
 */
export const INDIA_STATE_CODES: { code: string; name: string }[] = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '28', name: 'Andhra Pradesh' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh (New)' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

/** Permitted GST rates for taxable supplies (% values). */
export const PERMITTED_GST_RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28] as const;
export type PermittedGSTRate = (typeof PERMITTED_GST_RATES)[number];
