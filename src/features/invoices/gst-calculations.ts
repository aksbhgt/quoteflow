/**
 * GST Calculation Engine
 *
 * Implements CGST+SGST (intra-state) and IGST (inter-state) calculations
 * for Tax Invoices. Exempt and non-GST supplies always produce zero tax.
 *
 * ROUNDING POLICY (mirrors quotations/calculations.ts)
 * ─────────────────────────────────────────────────────
 *   round2(x) = Math.round(x * 100) / 100
 *
 * Applied in this order per item:
 *   1. taxableValue = round2(qty × rate × (1 − disc/100))
 *   2. taxAmount    = round2(taxableValue × gstRate / 100)
 *   3. cgst = sgst  = round2(taxAmount / 2)         [intra-state]
 *      igst          = taxAmount                     [inter-state; already rounded]
 *   4. lineTotal    = round2(taxableValue + taxAmount)
 *
 * Document totals are round2(sum of item fields), not sum of rounded items,
 * to absorb floating-point addition residue.
 *
 * COMPOSITION DEALERS (⚠ CA review required)
 * ─────────────────────────────────────────────
 * Composition levy is charged on aggregate turnover, not per supply.
 * This engine does NOT calculate composition levy. For composition
 * dealers, taxAmount/cgst/sgst/igst are all 0. Document this clearly
 * in the UI. CA review required before production use.
 *
 * EXPORT / SEZ (⚠ CA review required)
 * ─────────────────────────────────────
 * Zero-rated exports and SEZ supplies are NOT modelled. CA review required.
 */

import { round2 } from '../quotations/calculations';
import type {
  InvoiceItem,
  InvoiceItemFormData,
  InvoiceTaxSummary,
  SupplyTreatment,
} from './types';

// ─── Inter-state determination ───────────────────────────────────────────────

/**
 * Determine whether a supply is inter-state (IGST) or intra-state (CGST+SGST).
 *
 * Returns true (inter-state/IGST) when:
 *   - Either stateCode is null/empty (cannot determine → conservative: treat as inter)
 *   - supplierStateCode !== placeOfSupplyCode
 *
 * ⚠ CA review: This is a simplified rule. Special cases (exports, SEZ, deemed
 * exports, place-of-supply rules for services) are not modelled.
 */
export function determineIsInterState(
  supplierStateCode: string | null | undefined,
  placeOfSupply: string | null | undefined
): boolean {
  if (!supplierStateCode || !placeOfSupply) return true;
  return supplierStateCode.trim() !== placeOfSupply.trim();
}

// ─── Item-level calculations ─────────────────────────────────────────────────

/**
 * Calculate the taxable value for a single line item.
 * taxableValue = round2(quantity × unitRate × (1 − discountPercent / 100))
 *
 * Invalid inputs (NaN, negative, Infinity) are not guarded here;
 * callers must validate before calling.
 */
export function calcItemTaxableValue(
  quantity: number,
  unitRate: number,
  discountPercent: number
): number {
  return round2(quantity * unitRate * (1 - discountPercent / 100));
}

/**
 * Calculate the GST breakdown for a single line item.
 *
 * @param taxableValue   - Pre-computed taxable value (already rounded).
 * @param gstRatePercent - GST rate percentage (e.g. 18 for 18%).
 * @param supplyTreatment - 'taxable' | 'exempt' | 'non_gst'
 * @param isInterState   - If true, produces IGST; otherwise CGST+SGST.
 *
 * Returns:
 *   { taxAmount, cgst, sgst, igst }
 *
 * For exempt and non-GST supplies, all fields are 0 regardless of rate.
 */
export function calcItemTax(
  taxableValue: number,
  gstRatePercent: number,
  supplyTreatment: SupplyTreatment,
  isInterState: boolean
): { taxAmount: number; cgst: number; sgst: number; igst: number } {
  if (supplyTreatment !== 'taxable') {
    return { taxAmount: 0, cgst: 0, sgst: 0, igst: 0 };
  }

  const taxAmount = round2(taxableValue * gstRatePercent / 100);

  if (isInterState) {
    // IGST = full tax amount; CGST and SGST are zero.
    return { taxAmount, cgst: 0, sgst: 0, igst: taxAmount };
  } else {
    // CGST = SGST = half of taxAmount each.
    // round2 each half independently to avoid 0.005 split rounding issues.
    const half = round2(taxAmount / 2);
    return { taxAmount, cgst: half, sgst: half, igst: 0 };
  }
}

/**
 * Build a fully computed InvoiceItem from raw form data and inter-state flag.
 *
 * @param formItem   - Raw form values (strings).
 * @param isInterState - Determines IGST vs CGST+SGST.
 * @param id         - Unique ID to assign (caller-supplied to allow determinism in tests).
 */
export function calcInvoiceItem(
  formItem: InvoiceItemFormData,
  isInterState: boolean,
  id: string
): InvoiceItem {
  const quantity = Number(formItem.quantity) || 0;
  const unitRate = Number(formItem.unitRate) || 0;
  const discountPercent = formItem.discountPercent.trim()
    ? Number(formItem.discountPercent)
    : 0;
  const gstRatePercent = Number(formItem.gstRatePercent) || 0;

  const taxableValue = calcItemTaxableValue(quantity, unitRate, discountPercent);
  const { taxAmount, cgst, sgst, igst } = calcItemTax(
    taxableValue,
    gstRatePercent,
    formItem.supplyTreatment,
    isInterState
  );
  const lineTotal = round2(taxableValue + taxAmount);

  return {
    id,
    description: formItem.description.trim(),
    hsnSac: formItem.hsnSac.trim() || null,
    quantity,
    unitRate,
    discountPercent,
    supplyTreatment: formItem.supplyTreatment,
    gstRatePercent,
    taxableValue,
    taxAmount,
    cgst,
    sgst,
    igst,
    lineTotal,
  };
}

// ─── Document-level totals ───────────────────────────────────────────────────

/**
 * Aggregate item-level values into document totals.
 * Each total is round2(sum of items) to absorb floating-point residue.
 */
export function calcInvoiceTotals(items: InvoiceItem[]): InvoiceTaxSummary {
  let taxableTotal = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;

  for (const item of items) {
    taxableTotal += item.taxableValue;
    totalCgst += item.cgst;
    totalSgst += item.sgst;
    totalIgst += item.igst;
  }

  taxableTotal = round2(taxableTotal);
  totalCgst = round2(totalCgst);
  totalSgst = round2(totalSgst);
  totalIgst = round2(totalIgst);

  const totalTax = round2(totalCgst + totalSgst + totalIgst);
  const grandTotal = round2(taxableTotal + totalTax);

  return {
    taxableTotal,
    totalCgst,
    totalSgst,
    totalIgst,
    totalTax,
    grandTotal,
  };
}

/**
 * Calculate a live tax summary from raw form items (not yet persisted).
 * Used for live preview in the invoice form.
 */
export function calcLiveInvoiceSummary(
  formItems: InvoiceItemFormData[],
  isInterState: boolean
): InvoiceTaxSummary {
  const items: InvoiceItem[] = formItems.map((item, i) =>
    calcInvoiceItem(item, isInterState, `preview-${i}`)
  );
  return calcInvoiceTotals(items);
}
