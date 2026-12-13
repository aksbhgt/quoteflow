/**
 * Tests for the quotation calculation engine.
 *
 * Covers: round2, calcItemTotal, calcQuotationTotals, calcTotalsFromRaw.
 * Verifies the half-up rounding policy, floating-point edge cases,
 * and compound discount logic.
 */

import {
  round2,
  calcItemTotal,
  calcQuotationTotals,
  calcTotalsFromRaw,
} from '../calculations';

// ── round2 ────────────────────────────────────────────────────────────────────

describe('round2', () => {
  test('rounds down when fractional part < 0.5', () => {
    expect(round2(1.234)).toBe(1.23);
  });

  test('rounds up when fractional part >= 0.5 (half-up)', () => {
    expect(round2(1.235)).toBe(1.24);
    expect(round2(1.245)).toBe(1.25);
  });

  test('leaves exact 2dp values unchanged', () => {
    expect(round2(100.00)).toBe(100.00);
    expect(round2(0.01)).toBe(0.01);
  });

  test('handles zero', () => {
    expect(round2(0)).toBe(0);
  });

  test('handles negative values', () => {
    expect(round2(-1.235)).toBe(-1.24);
    expect(round2(-1.234)).toBe(-1.23);
  });

  test('handles large amounts (> 1 crore)', () => {
    expect(round2(1_00_00_000.555)).toBe(1_00_00_000.56);
  });
});

// ── calcItemTotal ─────────────────────────────────────────────────────────────

describe('calcItemTotal', () => {
  test('computes basic total without discount', () => {
    expect(calcItemTotal(2, 500, 0)).toBe(1000.00);
  });

  test('applies percentage discount correctly', () => {
    // 10 × 1000 = 10000, 10% off → 9000
    expect(calcItemTotal(10, 1000, 10)).toBe(9000.00);
  });

  test('handles 100% discount (zero total)', () => {
    expect(calcItemTotal(5, 200, 100)).toBe(0.00);
  });

  test('rounds result to 2dp', () => {
    // 3 × 10 × (1 - 0.333…%) — exact would be repeating decimal
    expect(calcItemTotal(3, 10, 1 / 3)).toBe(
      Math.round(3 * 10 * (1 - 1 / 3 / 100) * 100) / 100
    );
  });

  test('handles fractional quantity', () => {
    // 1.5 hours × ₹1000/hr = ₹1500
    expect(calcItemTotal(1.5, 1000, 0)).toBe(1500.00);
  });

  test('handles zero unit rate', () => {
    expect(calcItemTotal(5, 0, 0)).toBe(0.00);
  });

  test('INR edge case: ₹1,23,456.789 scenario', () => {
    // 999 × 123.579 → 123455.321, rounded → 123455.32
    const result = calcItemTotal(999, 123.579, 0);
    expect(result).toBe(Math.round(999 * 123.579 * 100) / 100);
  });

  test('floating-point accumulation: 3 × 0.1 should not be 0.30000000000000004', () => {
    // Without rounding this would be 0.030000000000000002 (discount=0, so 3 × 0.1)
    expect(calcItemTotal(3, 0.1, 0)).toBe(0.30);
  });
});

// ── calcQuotationTotals ───────────────────────────────────────────────────────

describe('calcQuotationTotals', () => {
  const items = [
    { total: 1000.00 },
    { total: 2500.50 },
    { total: 499.50 },
  ];

  test('computes subtotal as sum of item totals', () => {
    const { subtotal } = calcQuotationTotals(items, 0);
    expect(subtotal).toBe(4000.00);
  });

  test('discount of 0% produces zero discount amount', () => {
    const { discountAmount, grandTotal } = calcQuotationTotals(items, 0);
    expect(discountAmount).toBe(0);
    expect(grandTotal).toBe(4000.00);
  });

  test('applies quotation-level discount correctly', () => {
    // 10% of 4000 = 400, grand total = 3600
    const { discountAmount, grandTotal } = calcQuotationTotals(items, 10);
    expect(discountAmount).toBe(400.00);
    expect(grandTotal).toBe(3600.00);
  });

  test('100% discount results in zero grand total', () => {
    const { grandTotal } = calcQuotationTotals(items, 100);
    expect(grandTotal).toBe(0.00);
  });

  test('rounds subtotal to absorb floating-point residue', () => {
    // Three items whose exact sum has floating-point residue
    const trickyItems = [
      { total: 0.10 },
      { total: 0.20 },
      { total: 0.30 },
    ];
    const { subtotal } = calcQuotationTotals(trickyItems, 0);
    expect(subtotal).toBe(0.60);
    // Without round2 this would be 0.6000000000000001
  });

  test('rounds discount amount to 2dp', () => {
    // 7% of 100.01 = 7.0007 → rounds to 7.00
    const { discountAmount } = calcQuotationTotals([{ total: 100.01 }], 7);
    expect(discountAmount).toBe(7.00);
  });

  test('empty item list produces all zeros', () => {
    const result = calcQuotationTotals([], 10);
    expect(result.subtotal).toBe(0);
    expect(result.discountAmount).toBe(0);
    expect(result.grandTotal).toBe(0);
  });
});

// ── calcTotalsFromRaw ─────────────────────────────────────────────────────────

describe('calcTotalsFromRaw', () => {
  test('computes totals from raw numeric inputs', () => {
    const raw = [
      { quantity: 2, unitRate: 500, discountPercent: 0 },
      { quantity: 1, unitRate: 1000, discountPercent: 10 },
    ];
    // item1 total = 1000, item2 total = 900, subtotal = 1900
    const { subtotal, grandTotal } = calcTotalsFromRaw(raw, 0);
    expect(subtotal).toBe(1900.00);
    expect(grandTotal).toBe(1900.00);
  });

  test('applies quotation-level discount on top of item discounts', () => {
    const raw = [{ quantity: 1, unitRate: 1000, discountPercent: 10 }];
    // item total = 900; quotation discount 5% = 45; grand total = 855
    const { discountAmount, grandTotal } = calcTotalsFromRaw(raw, 5);
    expect(discountAmount).toBe(45.00);
    expect(grandTotal).toBe(855.00);
  });
});
