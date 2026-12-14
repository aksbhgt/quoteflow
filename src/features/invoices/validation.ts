/**
 * Invoice Form Validation
 *
 * Validates all raw string inputs from TextInput fields before they are
 * parsed, computed, or persisted.
 *
 * GSTIN format: /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
 *   Positions:  1-2  = state code (01-38)
 *               3-7  = PAN characters 1-5
 *               8-11 = PAN characters 6-9 (digits)
 *               12   = PAN character 10 (alpha)
 *               13   = entity number (1-9 or A-Z)
 *               14   = always 'Z'
 *               15   = checksum (digit or alpha)
 * Note: This validates the structural format only. GSTIN checksum
 * verification and GSTN database lookup are NOT performed in V1.
 *
 * HSN/SAC format: 4–8 digit numeric string (optional field).
 * This app does not validate against the official HSN/SAC master list.
 * CA review required.
 */

import type {
    GSTRegistrationStatus,
    InvoiceDocumentType,
    InvoiceFormData,
    InvoiceItemFormData,
    SupplierSnapshot,
} from './types';
import { INDIA_STATE_CODES, PERMITTED_GST_RATES as RATES } from './types';

// ─── Constants ───────────────────────────────────────────────────────────────

/** Maximum description length per line item. */
const MAX_ITEM_DESCRIPTION_LENGTH = 300;

/** Maximum quantity per line item. */
const MAX_QUANTITY = 10_000_000;

/** Maximum unit rate in rupees (10 crore). */
const MAX_UNIT_RATE = 10_00_00_000;

/** Maximum notes/terms length. */
export const MAX_NOTES_LENGTH = 1000;
export const MAX_TERMS_LENGTH = 1000;

/** Set of valid state codes for O(1) lookup. */
const VALID_STATE_CODES = new Set(INDIA_STATE_CODES.map((s) => s.code));

/** Set of valid GST rates for O(1) lookup. */
const VALID_GST_RATES = new Set<number>(RATES as unknown as number[]);

/** GSTIN structural pattern — format validation only, not checksum. */
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** HSN/SAC: 4 to 8 numeric digits. */
const HSN_SAC_REGEX = /^[0-9]{4,8}$/;

// ─── Error types ─────────────────────────────────────────────────────────────

export type InvoiceItemErrors = Partial<Record<keyof InvoiceItemFormData, string>>;

export type InvoiceFormErrors = {
  documentType?: string;
  clientId?: string;
  placeOfSupply?: string;
  items?: InvoiceItemErrors[];
  itemList?: string;
  supplier?: string;
  notes?: string;
  terms?: string;
};

// ─── GSTIN validation ────────────────────────────────────────────────────────

/**
 * Validate a GSTIN string.
 * Returns an error message if invalid, or null if valid.
 *
 * Rules:
 *   - Empty string is considered "not provided" — not an error (field is optional).
 *   - Non-empty values must pass the structural regex.
 *   - The state code embedded in positions 1-2 must be in INDIA_STATE_CODES.
 */
export function validateGSTIN(value: string): string | null {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) return null; // Optional field — absent is valid.

  if (!GSTIN_REGEX.test(trimmed)) {
    return 'GSTIN must be 15 characters: 2 digits, 5 letters, 4 digits, 1 letter, 1 alphanumeric, Z, 1 alphanumeric. Example: 27AABCU9603R1ZM';
  }

  const stateCode = trimmed.slice(0, 2);
  if (!VALID_STATE_CODES.has(stateCode)) {
    return `GSTIN state code "${stateCode}" is not a recognised Indian state/UT code.`;
  }

  return null;
}

/**
 * Extract the two-digit state code from a valid GSTIN.
 * Returns null if the GSTIN is empty or structurally invalid.
 */
export function stateCodeFromGSTIN(gstin: string): string | null {
  const trimmed = gstin.trim().toUpperCase();
  if (!GSTIN_REGEX.test(trimmed)) return null;
  return trimmed.slice(0, 2);
}

// ─── HSN/SAC validation ───────────────────────────────────────────────────────

/**
 * Validate an HSN/SAC code string.
 * Returns an error message if invalid, or null if valid.
 *
 * Empty value is acceptable (optional field).
 * Non-empty values must be 4–8 numeric digits.
 */
export function validateHSNSAC(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null; // Optional.
  if (!HSN_SAC_REGEX.test(trimmed)) {
    return 'HSN/SAC must be 4 to 8 numeric digits (e.g. 9983 or 84713000).';
  }
  return null;
}

// ─── State code validation ───────────────────────────────────────────────────

/**
 * Validate a place-of-supply state code.
 * Returns an error message if invalid, or null if valid.
 */
export function validateStateCode(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Place of supply is required.';
  if (!VALID_STATE_CODES.has(trimmed)) {
    return `"${trimmed}" is not a recognised Indian state/UT code.`;
  }
  return null;
}

export function validateInvoiceContext(
  supplierSnapshot: SupplierSnapshot,
  placeOfSupply: string,
  registrationStatus?: GSTRegistrationStatus
): Pick<InvoiceFormErrors, 'supplier' | 'placeOfSupply'> {
  const errors: Pick<InvoiceFormErrors, 'supplier' | 'placeOfSupply'> = {};
  const supplierName = supplierSnapshot.name.trim();
  const businessName = supplierSnapshot.businessName?.trim() ?? '';
  const address = supplierSnapshot.address?.trim() ?? '';
  const gstin = supplierSnapshot.gstin?.trim().toUpperCase() ?? '';
  const supplierStateCode = supplierSnapshot.stateCode?.trim() ?? '';

  if (!supplierName || !businessName || !address) {
    errors.supplier =
      'Complete the owner name, business name, and address in your business profile.';
  }

  const gstinError = validateGSTIN(gstin);
  if (gstinError) {
    errors.supplier = 'The business profile GSTIN is invalid.';
  } else if (
    (registrationStatus === 'regular' ||
      registrationStatus === 'composition') &&
    !gstin
  ) {
    errors.supplier = 'A GSTIN is required for this registration status.';
  }

  if (validateStateCode(supplierStateCode)) {
    errors.supplier = 'A valid supplier state code is required.';
  } else {
    const gstinStateCode = stateCodeFromGSTIN(gstin);
    if (gstinStateCode && gstinStateCode !== supplierStateCode) {
      errors.supplier = 'Supplier state code must match the GSTIN.';
    }
  }

  if (validateStateCode(placeOfSupply)) {
    errors.placeOfSupply = 'A valid place of supply is required.';
  }

  return errors;
}

// ─── GST rate validation ─────────────────────────────────────────────────────

/**
 * Validate a GST rate string.
 * Returns an error message if invalid, or null if valid.
 */
export function validateGSTRate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'GST rate is required.';
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return 'Enter a valid GST rate.';
  if (!VALID_GST_RATES.has(num)) {
    return `${num}% is not a permitted GST rate. Permitted: ${RATES.join(', ')}%.`;
  }
  return null;
}

// ─── Document type eligibility ───────────────────────────────────────────────

/**
 * Determine which document types are permitted for a given registration status.
 *
 * Rules (CA review required for edge cases):
 *   regular      → tax_invoice, bill_of_supply
 *   composition  → bill_of_supply only
 *   unregistered → non_gst_invoice only
 */
export function permittedDocumentTypes(
  registrationStatus: GSTRegistrationStatus
): InvoiceDocumentType[] {
  switch (registrationStatus) {
    case 'regular':
      return ['tax_invoice', 'bill_of_supply'];
    case 'composition':
      return ['bill_of_supply'];
    case 'unregistered':
      return ['non_gst_invoice'];
  }
}

/**
 * Validate that the chosen document type is permitted for the registration status.
 * Returns an error message if ineligible, or null if permitted.
 */
export function validateDocumentTypeEligibility(
  documentType: InvoiceDocumentType,
  registrationStatus: GSTRegistrationStatus
): string | null {
  const permitted = permittedDocumentTypes(registrationStatus);
  if (!permitted.includes(documentType)) {
    const labels: Record<InvoiceDocumentType, string> = {
      tax_invoice: 'Tax Invoice',
      bill_of_supply: 'Bill of Supply',
      non_gst_invoice: 'Non-GST Invoice',
    };
    const regLabels: Record<GSTRegistrationStatus, string> = {
      regular: 'Regular GST',
      composition: 'Composition',
      unregistered: 'Unregistered',
    };
    return `${labels[documentType]} is not permitted for a ${regLabels[registrationStatus]} registrant.`;
  }
  return null;
}

// ─── Line item validation ────────────────────────────────────────────────────

/**
 * Validate a single invoice line item's raw form data.
 * Returns an object with one error string per failing field.
 */
export function validateInvoiceItem(
  data: InvoiceItemFormData,
  index: number,
  documentType: InvoiceDocumentType,
  registrationStatus?: GSTRegistrationStatus
): InvoiceItemErrors {
  const errors: InvoiceItemErrors = {};
  const ordinal = `Item ${index + 1}`;

  // Description
  const description = data.description.trim();
  if (!description) {
    errors.description = `${ordinal}: Description is required.`;
  } else if (description.length > MAX_ITEM_DESCRIPTION_LENGTH) {
    errors.description = `${ordinal}: Description cannot exceed ${MAX_ITEM_DESCRIPTION_LENGTH} characters.`;
  }

  // HSN/SAC (optional)
  const hsnErr = validateHSNSAC(data.hsnSac);
  if (hsnErr) errors.hsnSac = `${ordinal}: ${hsnErr}`;

  // Quantity
  const quantityRaw = data.quantity.trim();
  if (!quantityRaw) {
    errors.quantity = `${ordinal}: Quantity is required.`;
  } else {
    const qty = Number(quantityRaw);
    if (!Number.isFinite(qty)) {
      errors.quantity = `${ordinal}: Enter a valid number for quantity.`;
    } else if (qty <= 0) {
      errors.quantity = `${ordinal}: Quantity must be greater than zero.`;
    } else if (qty > MAX_QUANTITY) {
      errors.quantity = `${ordinal}: Quantity cannot exceed 1,00,00,000.`;
    }
  }

  // Unit rate
  const rateRaw = data.unitRate.trim();
  if (!rateRaw) {
    errors.unitRate = `${ordinal}: Unit rate is required.`;
  } else {
    const rate = Number(rateRaw);
    if (!Number.isFinite(rate)) {
      errors.unitRate = `${ordinal}: Enter a valid amount for unit rate.`;
    } else if (rate < 0) {
      errors.unitRate = `${ordinal}: Unit rate cannot be negative.`;
    } else if (rate > MAX_UNIT_RATE) {
      errors.unitRate = `${ordinal}: Unit rate cannot exceed ₹1,00,00,000.`;
    }
  }

  // Discount (optional)
  const discRaw = data.discountPercent.trim();
  if (discRaw !== '') {
    const disc = Number(discRaw);
    if (!Number.isFinite(disc)) {
      errors.discountPercent = `${ordinal}: Enter a valid discount percentage.`;
    } else if (disc < 0) {
      errors.discountPercent = `${ordinal}: Discount cannot be negative.`;
    } else if (disc > 100) {
      errors.discountPercent = `${ordinal}: Discount cannot exceed 100%.`;
    }
  }

  // Supply treatment — non_gst items are forbidden on a Tax Invoice
  if (data.supplyTreatment === 'non_gst' && documentType === 'tax_invoice') {
    errors.supplyTreatment =
      `${ordinal}: Non-GST supplies cannot appear on a Tax Invoice. ` +
      `Use a Bill of Supply or Non-GST Invoice.`;
  }
  if (
    registrationStatus === 'unregistered' &&
    data.supplyTreatment === 'taxable'
  ) {
    errors.supplyTreatment =
      `${ordinal}: GST-taxable items cannot be charged on a Non-GST Invoice.`;
  }
  if (
    registrationStatus === 'composition' &&
    data.supplyTreatment === 'taxable'
  ) {
    errors.supplyTreatment =
      `${ordinal}: Composition levy calculation is not supported for taxable items.`;
  }

  // GST rate — required and must be a permitted rate for taxable supplies;
  // must be 0 for non-taxable supplies.
  if (data.supplyTreatment === 'taxable') {
    const rateErr = validateGSTRate(data.gstRatePercent);
    if (rateErr) errors.gstRatePercent = `${ordinal}: ${rateErr}`;
  } else {
    // For exempt/non-GST, rate must be 0 or empty.
    const rateRaw2 = data.gstRatePercent.trim();
    if (rateRaw2 !== '' && rateRaw2 !== '0') {
      const rateNum = Number(rateRaw2);
      if (Number.isFinite(rateNum) && rateNum !== 0) {
        errors.gstRatePercent =
          `${ordinal}: GST rate must be 0 for ${data.supplyTreatment} supplies.`;
      }
    }
  }

  return errors;
}

// ─── Full form validation ────────────────────────────────────────────────────

/**
 * Validate the full invoice form.
 * Returns an object with field-level errors; empty means valid.
 */
export function validateInvoiceForm(
  data: InvoiceFormData,
  registrationStatus: GSTRegistrationStatus,
  supplierSnapshot?: SupplierSnapshot
): InvoiceFormErrors {
  const errors: InvoiceFormErrors = {};

  // Document type
  const docTypeErr = validateDocumentTypeEligibility(
    data.documentType,
    registrationStatus
  );
  if (docTypeErr) errors.documentType = docTypeErr;

  // Place of supply
  const posErr = validateStateCode(data.placeOfSupply);
  if (posErr) errors.placeOfSupply = posErr;

  if (supplierSnapshot) {
    const contextErrors = validateInvoiceContext(
      supplierSnapshot,
      data.placeOfSupply,
      registrationStatus
    );
    Object.assign(errors, contextErrors);
  }

  // Items
  if (data.items.length === 0) {
    errors.itemList = 'Add at least one line item.';
  } else {
    const itemErrors = data.items.map((item, i) =>
      validateInvoiceItem(item, i, data.documentType, registrationStatus)
    );
    const hasItemErrors = itemErrors.some((e) => Object.keys(e).length > 0);
    if (hasItemErrors) {
      errors.items = itemErrors;
    }
  }

  // Notes (optional)
  if (data.notes.trim().length > MAX_NOTES_LENGTH) {
    errors.notes = `Notes cannot exceed ${MAX_NOTES_LENGTH} characters.`;
  }

  // Terms (optional)
  if (data.terms.trim().length > MAX_TERMS_LENGTH) {
    errors.terms = `Terms cannot exceed ${MAX_TERMS_LENGTH} characters.`;
  }

  return errors;
}

/**
 * Returns true if an InvoiceFormErrors object contains no errors.
 */
export function isInvoiceFormValid(errors: InvoiceFormErrors): boolean {
  if (errors.documentType || errors.clientId || errors.placeOfSupply) return false;
  if (errors.itemList || errors.supplier || errors.notes || errors.terms) return false;
  if (errors.items) {
    return errors.items.every((e) => Object.keys(e).length === 0);
  }
  return true;
}

/**
 * Returns the first error message found in an InvoiceFormErrors object,
 * or null if no errors. Useful for Alert dialogs.
 */
export function firstInvoiceFormError(errors: InvoiceFormErrors): string | null {
  if (errors.documentType) return errors.documentType;
  if (errors.placeOfSupply) return errors.placeOfSupply;
  if (errors.supplier) return errors.supplier;
  if (errors.itemList) return errors.itemList;
  if (errors.items) {
    for (const itemErr of errors.items) {
      const first = Object.values(itemErr)[0];
      if (first) return first;
    }
  }
  if (errors.notes) return errors.notes;
  if (errors.terms) return errors.terms;
  return null;
}
