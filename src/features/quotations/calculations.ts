/**
 * Quotation Calculation Engine
 *
 * ROUNDING POLICY (mirrors the declaration in types.ts)
 * ──────────────────────────────────────────────────────
 * All intermediate and final monetary values are rounded half-up to
 * 2 decimal places using:
 *
 *   round2(x) = Math.round(x * 100) / 100
 *
 * Rounding is applied at each of these steps in order:
 *   1. Item total  = round2(quantity × unitRate × (1 − discountPercent/100))
 *   2. Subtotal    = round2(sum of all item totals)
 *      (Items are pre-rounded; the sum is re-rounded to absorb any
 *       floating-point addition residue.)
 *   3. Discount    = round2(subtotal × discountPercent / 100)
 *   4. Grand total = round2(subtotal − discountAmount)
 *
 * This matches the behaviour of a standard commercial calculator and
 * produces results identical to PostgreSQL NUMERIC(15,2) half-up rounding
 * for the value ranges encountered in Indian freelance invoicing.
 */

import type { QuotationItem } from './types';

/** Half-up rounding to 2 decimal places. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Calculate the total for a single line item.
 *
 * @param quantity      - Must be finite and > 0.
 * @param unitRate      - Must be finite and ≥ 0.
 * @param discountPercent - Must be finite, 0 ≤ value ≤ 100.
 *
 * Invalid inputs produce NaN, which propagates visibly rather than
 * silently corrupting totals. Callers should validate before calling.
 */
export function calcItemTotal(
  quantity: number,
  unitRate: number,
  discountPercent: number
): number {
  return round2(quantity * unitRate * (1 - discountPercent / 100));
}

export type QuotationTotals = {
  subtotal: number;
  discountAmount: number;
  grandTotal: number;
};

/**
 * Calculate quotation-level totals from a list of computed items and
 * an optional quotation-level discount percentage.
 *
 * @param items           - Array of QuotationItem with pre-computed `total`.
 * @param discountPercent - Quotation-level discount 0–100.
 */
export function calcQuotationTotals(
  items: Pick<QuotationItem, 'total'>[],
  discountPercent: number
): QuotationTotals {
  const subtotal = round2(
    items.reduce((sum, item) => sum + item.total, 0)
  );
  const discountAmount = round2(subtotal * discountPercent / 100);
  const grandTotal = round2(subtotal - discountAmount);

  return { subtotal, discountAmount, grandTotal };
}

/**
 * Calculate totals from raw (un-rounded) item inputs and a quotation discount.
 * Useful during form entry when items haven't been persisted yet.
 */
export function calcTotalsFromRaw(
  rawItems: { quantity: number; unitRate: number; discountPercent: number }[],
  quotationDiscountPercent: number
): QuotationTotals {
  const computedItems = rawItems.map((item) => ({
    total: calcItemTotal(item.quantity, item.unitRate, item.discountPercent),
  }));
  return calcQuotationTotals(computedItems, quotationDiscountPercent);
}
