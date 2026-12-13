/**
 * Quotation Form Validation
 *
 * Validates raw string inputs from TextInput fields before they are
 * parsed into numbers or persisted. All numeric fields are validated for:
 *   - Empty / whitespace-only input
 *   - Non-numeric strings
 *   - Non-finite results (NaN, Infinity, -Infinity)
 *   - Negative values (where positive is required)
 *   - Zero values (where positive is required)
 *   - Values exceeding defined maximums
 */

import type { QuotationFormData, QuotationItemFormData } from './types';

export type QuotationItemErrors = Partial<Record<keyof QuotationItemFormData, string>>;

export type QuotationFormErrors = {
  items?: QuotationItemErrors[];
  discountPercent?: string;
  /** Set when the item list itself is the problem (e.g. empty). */
  itemList?: string;
};

/** Maximum quantity per line item (10 million units). */
const MAX_QUANTITY = 10_000_000;

/** Maximum unit rate in rupees (10 crore). */
const MAX_UNIT_RATE = 10_00_00_000;

/** Maximum description length in characters. */
const MAX_DESCRIPTION_LENGTH = 300;

/** Maximum notes length in characters. */
export const MAX_NOTES_LENGTH = 1000;

/**
 * Parse a string to a finite number, returning null if the input is
 * empty, non-numeric, or results in a non-finite value.
 */
export function parseFinitePositive(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  return value;
}

/**
 * Validate a single line item's raw form data.
 * Returns an object with one error string per failing field.
 */
export function validateQuotationItem(
  data: QuotationItemFormData,
  index: number
): QuotationItemErrors {
  const errors: QuotationItemErrors = {};
  const ordinal = `Item ${index + 1}`;

  const description = data.description.trim();
  if (!description) {
    errors.description = `${ordinal}: Description is required.`;
  } else if (description.length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `${ordinal}: Description cannot exceed ${MAX_DESCRIPTION_LENGTH} characters.`;
  }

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

  return errors;
}

/**
 * Validate the full quotation form.
 * Returns an object with field-level errors; empty means valid.
 */
export function validateQuotationForm(
  data: QuotationFormData
): QuotationFormErrors {
  const errors: QuotationFormErrors = {};

  if (data.items.length === 0) {
    errors.itemList = 'Add at least one line item.';
  } else {
    const itemErrors = data.items.map((item, i) =>
      validateQuotationItem(item, i)
    );
    const hasItemErrors = itemErrors.some(
      (e) => Object.keys(e).length > 0
    );
    if (hasItemErrors) {
      errors.items = itemErrors;
    }
  }

  const discRaw = data.discountPercent.trim();
  if (discRaw !== '') {
    const disc = Number(discRaw);
    if (!Number.isFinite(disc)) {
      errors.discountPercent = 'Enter a valid discount percentage.';
    } else if (disc < 0) {
      errors.discountPercent = 'Discount cannot be negative.';
    } else if (disc > 100) {
      errors.discountPercent = 'Discount cannot exceed 100%.';
    }
  }

  return errors;
}

/**
 * Returns true if a QuotationFormErrors object contains no errors.
 */
export function isQuotationFormValid(errors: QuotationFormErrors): boolean {
  if (errors.itemList || errors.discountPercent) return false;
  if (errors.items) {
    return errors.items.every((e) => Object.keys(e).length === 0);
  }
  return true;
}
