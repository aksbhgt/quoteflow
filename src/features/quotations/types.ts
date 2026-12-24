/**
 * Quotation Management — Type Definitions
 *
 * MONETARY ROUNDING POLICY
 * ─────────────────────────
 * All monetary amounts are stored and transported as JavaScript numbers
 * representing decimal rupees (e.g. 1234.50).
 *
 * Rounding rule: half-up to 2 decimal places (standard commercial rounding).
 * Applied at: item total, subtotal, discount amount, and grand total.
 *
 * Implementation: Math.round(value * 100) / 100
 * This avoids floating-point accumulation errors for values up to ~90 trillion,
 * well beyond any practical invoice amount.
 *
 * Future Supabase migration: values map directly to PostgreSQL NUMERIC(15,2).
 * No unit conversion required; the shape of every record is intentionally
 * compatible with the planned database schema (see ARCHITECTURE.md).
 */

export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'declined' | 'expired';

/**
 * A single line item within a quotation.
 * Stored with pre-computed total so the UI never needs to recalculate
 * persisted values and so a future server can audit them.
 */
export type QuotationItem = {
  /** Local unique identifier within this quotation. */
  id: string;
  description: string;
  quantity: number;
  unitRate: number;
  /** Percentage discount on this line item, 0–100. */
  discountPercent: number;
  /** Pre-computed: quantity × unitRate × (1 - discountPercent / 100), rounded half-up to 2dp. */
  total: number;
};

/**
 * A complete quotation record.
 * Shape is intentionally compatible with the planned `documents` table.
 */
export type Quotation = {
  id: string;
  /** Human-readable number, e.g. "QTN-2024-0001". */
  quotationNumber: string;
  status: QuotationStatus;
  clientId: string | null;
  clientSnapshot: ClientSnapshot | null;
  items: QuotationItem[];
  notes: string | null;
  /** Sum of all item totals before quotation-level discount. */
  subtotal: number;
  /** Percentage discount applied to the subtotal, 0–100. */
  discountPercent: number;
  /** Pre-computed discount amount = subtotal × discountPercent / 100, rounded half-up to 2dp. */
  discountAmount: number;
  /** Pre-computed: subtotal − discountAmount. */
  grandTotal: number;
  version: number;
  createdAt: string;
  updatedAt: string;
};

/**
 * Snapshot of client data at the time the quotation is created.
 * Stored inline so the quotation remains accurate if the client record is later edited.
 */
export type ClientSnapshot = {
  name: string;
  businessName: string | null;
  phone: string;
  email: string | null;
  billingAddress: string | null;
  gstin: string | null;
};

/**
 * Raw form data for a line item before validation and calculation.
 * All numeric fields are strings to match TextInput behavior.
 */
export type QuotationItemFormData = {
  description: string;
  quantity: string;
  unitRate: string;
  discountPercent: string;
};

/**
 * Raw form data for a quotation before validation.
 */
export type QuotationFormData = {
  clientId: string;
  items: QuotationItemFormData[];
  notes: string;
  discountPercent: string;
};
