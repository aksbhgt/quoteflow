/**
 * Tests for INR formatting and quotation validation.
 */

import { formatINR, formatPercent } from '../formatting';
import type { QuotationFormData, QuotationItemFormData } from '../types';
import {
    isQuotationFormValid,
    parseFinitePositive,
    validateQuotationForm,
    validateQuotationItem,
} from '../validation';

// ── formatINR ─────────────────────────────────────────────────────────────────

describe('formatINR', () => {
  test('formats zero', () => {
    expect(formatINR(0)).toBe('₹0.00');
  });

  test('formats amounts under 1000 (no grouping)', () => {
    expect(formatINR(999)).toBe('₹999.00');
    expect(formatINR(1)).toBe('₹1.00');
    expect(formatINR(100)).toBe('₹100.00');
  });

  test('formats 1000–9999 with one group separator', () => {
    expect(formatINR(1000)).toBe('₹1,000.00');
    expect(formatINR(9999)).toBe('₹9,999.00');
  });

  test('formats Indian lakhs correctly', () => {
    expect(formatINR(10000)).toBe('₹10,000.00');
    expect(formatINR(100000)).toBe('₹1,00,000.00');
    expect(formatINR(500000)).toBe('₹5,00,000.00');
  });

  test('formats amounts > 10 lakh', () => {
    expect(formatINR(1234567)).toBe('₹12,34,567.00');
    expect(formatINR(10000000)).toBe('₹1,00,00,000.00');
  });

  test('formats 2dp decimal part', () => {
    expect(formatINR(1234.5)).toBe('₹1,234.50');
    expect(formatINR(1234.56)).toBe('₹1,234.56');
  });

  test('rounds to 2dp', () => {
    // 1234.555 → rounds half-up to 1234.56
    expect(formatINR(1234.555)).toBe('₹1,234.56');
    expect(formatINR(1234.554)).toBe('₹1,234.55');
  });

  test('formats negative values with minus sign between symbol and digits', () => {
    expect(formatINR(-500)).toBe('₹−500.00');
    expect(formatINR(-1234567)).toBe('₹−12,34,567.00');
  });

  test('treats NaN as 0', () => {
    expect(formatINR(NaN)).toBe('₹0.00');
  });

  test('treats Infinity as 0', () => {
    expect(formatINR(Infinity)).toBe('₹0.00');
    expect(formatINR(-Infinity)).toBe('₹0.00');
  });

  test('formats large crore amounts', () => {
    // ₹1,23,45,678.90
    expect(formatINR(12345678.9)).toBe('₹1,23,45,678.90');
  });
});

// ── formatPercent ─────────────────────────────────────────────────────────────

describe('formatPercent', () => {
  test('formats integer percent', () => {
    expect(formatPercent(10)).toBe('10%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(100)).toBe('100%');
  });

  test('strips trailing zeros', () => {
    expect(formatPercent(2.5)).toBe('2.5%');
    expect(formatPercent(2.50)).toBe('2.5%');
  });

  test('rounds to 2dp', () => {
    expect(formatPercent(2.555)).toBe('2.56%');
  });

  test('handles non-finite values', () => {
    expect(formatPercent(NaN)).toBe('0%');
    expect(formatPercent(Infinity)).toBe('0%');
  });
});

// ── parseFinitePositive ───────────────────────────────────────────────────────

describe('parseFinitePositive', () => {
  test('parses valid positive numbers', () => {
    expect(parseFinitePositive('10')).toBe(10);
    expect(parseFinitePositive('1.5')).toBe(1.5);
    expect(parseFinitePositive('0')).toBe(0);
  });

  test('returns null for empty string', () => {
    expect(parseFinitePositive('')).toBeNull();
    expect(parseFinitePositive('   ')).toBeNull();
  });

  test('returns null for non-numeric strings', () => {
    expect(parseFinitePositive('abc')).toBeNull();
    expect(parseFinitePositive('1a')).toBeNull();
  });

  test('returns null for Infinity', () => {
    expect(parseFinitePositive('Infinity')).toBeNull();
    expect(parseFinitePositive('-Infinity')).toBeNull();
  });

  test('returns null for NaN', () => {
    expect(parseFinitePositive('NaN')).toBeNull();
  });
});

// ── validateQuotationItem ─────────────────────────────────────────────────────

describe('validateQuotationItem', () => {
  const valid: QuotationItemFormData = {
    description: 'Web design',
    quantity: '2',
    unitRate: '5000',
    discountPercent: '',
  };

  test('accepts a valid item with no discount', () => {
    const errors = validateQuotationItem(valid, 0);
    expect(Object.keys(errors)).toHaveLength(0);
  });

  test('accepts a valid item with a discount', () => {
    const errors = validateQuotationItem({ ...valid, discountPercent: '10' }, 0);
    expect(Object.keys(errors)).toHaveLength(0);
  });

  test('rejects empty description', () => {
    const errors = validateQuotationItem({ ...valid, description: '' }, 0);
    expect(errors.description).toBeDefined();
  });

  test('rejects description over 300 characters', () => {
    const errors = validateQuotationItem(
      { ...valid, description: 'a'.repeat(301) },
      0
    );
    expect(errors.description).toBeDefined();
  });

  test('rejects empty quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: '' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects zero quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: '0' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects negative quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: '-1' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects non-numeric quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: 'abc' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects Infinity as quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: 'Infinity' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects NaN as quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: 'NaN' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects quantity exceeding maximum', () => {
    const errors = validateQuotationItem(
      { ...valid, quantity: '10000001' },
      0
    );
    expect(errors.quantity).toBeDefined();
  });

  test('rejects empty unit rate', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '' }, 0);
    expect(errors.unitRate).toBeDefined();
  });

  test('accepts zero unit rate (free item)', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '0' }, 0);
    expect(errors.unitRate).toBeUndefined();
  });

  test('rejects negative unit rate', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '-1' }, 0);
    expect(errors.unitRate).toBeDefined();
  });

  test('rejects non-finite unit rate', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: 'Infinity' }, 0);
    expect(errors.unitRate).toBeDefined();
  });

  test('rejects non-numeric unit rate', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '5k' }, 0);
    expect(errors.unitRate).toBeDefined();
  });

  test('rejects negative discount', () => {
    const errors = validateQuotationItem(
      { ...valid, discountPercent: '-5' },
      0
    );
    expect(errors.discountPercent).toBeDefined();
  });

  test('rejects discount over 100', () => {
    const errors = validateQuotationItem(
      { ...valid, discountPercent: '101' },
      0
    );
    expect(errors.discountPercent).toBeDefined();
  });

  test('accepts discount of exactly 100', () => {
    const errors = validateQuotationItem(
      { ...valid, discountPercent: '100' },
      0
    );
    expect(errors.discountPercent).toBeUndefined();
  });

  test('rejects non-finite discount', () => {
    const errors = validateQuotationItem(
      { ...valid, discountPercent: 'NaN' },
      0
    );
    expect(errors.discountPercent).toBeDefined();
  });

  test('error messages include item ordinal', () => {
    const errors = validateQuotationItem({ ...valid, description: '' }, 2);
    expect(errors.description).toMatch(/Item 3/);
  });
});

// ── validateQuotationForm ─────────────────────────────────────────────────────

describe('validateQuotationForm', () => {
  const validItem: QuotationItemFormData = {
    description: 'Consulting',
    quantity: '3',
    unitRate: '2000',
    discountPercent: '',
  };

  const validForm: QuotationFormData = {
    clientId: '',
    items: [validItem],
    notes: '',
    discountPercent: '',
  };

  test('accepts a valid form with one item', () => {
    const errors = validateQuotationForm(validForm);
    expect(isQuotationFormValid(errors)).toBe(true);
  });

  test('rejects form with no items', () => {
    const errors = validateQuotationForm({ ...validForm, items: [] });
    expect(errors.itemList).toBeDefined();
    expect(isQuotationFormValid(errors)).toBe(false);
  });

  test('propagates item errors', () => {
    const badItem: QuotationItemFormData = {
      ...validItem,
      quantity: '-1',
    };
    const errors = validateQuotationForm({ ...validForm, items: [badItem] });
    expect(errors.items?.[0]?.quantity).toBeDefined();
    expect(isQuotationFormValid(errors)).toBe(false);
  });

  test('rejects negative quotation discount', () => {
    const errors = validateQuotationForm({
      ...validForm,
      discountPercent: '-5',
    });
    expect(errors.discountPercent).toBeDefined();
  });

  test('rejects quotation discount over 100', () => {
    const errors = validateQuotationForm({
      ...validForm,
      discountPercent: '101',
    });
    expect(errors.discountPercent).toBeDefined();
  });

  test('accepts empty string discount (optional field)', () => {
    const errors = validateQuotationForm({
      ...validForm,
      discountPercent: '',
    });
    expect(errors.discountPercent).toBeUndefined();
  });

  test('accepts form with multiple valid items', () => {
    const errors = validateQuotationForm({
      ...validForm,
      items: [validItem, { ...validItem, description: 'Design' }],
    });
    expect(isQuotationFormValid(errors)).toBe(true);
  });
});

// ── Additional validation edge cases ─────────────────────────────────────────

describe('validateQuotationItem — additional edge cases', () => {
  const valid: QuotationItemFormData = {
    description: 'Web design',
    quantity: '2',
    unitRate: '5000',
    discountPercent: '',
  };

  test('rejects whitespace-only description', () => {
    const errors = validateQuotationItem({ ...valid, description: '   ' }, 0);
    expect(errors.description).toBeDefined();
  });

  test('accepts description of exactly 300 characters', () => {
    const errors = validateQuotationItem(
      { ...valid, description: 'a'.repeat(300) },
      0
    );
    expect(errors.description).toBeUndefined();
  });

  test('accepts quantity at the exact maximum (10,000,000)', () => {
    const errors = validateQuotationItem({ ...valid, quantity: '10000000' }, 0);
    expect(errors.quantity).toBeUndefined();
  });

  test('rejects quantity one above the maximum (10,000,001)', () => {
    const errors = validateQuotationItem({ ...valid, quantity: '10000001' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('accepts unit rate at the exact maximum', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '100000000' }, 0);
    expect(errors.unitRate).toBeUndefined();
  });

  test('rejects unit rate one above the maximum', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '100000001' }, 0);
    expect(errors.unitRate).toBeDefined();
  });

  test('accepts discount of exactly 0 as a string', () => {
    const errors = validateQuotationItem({ ...valid, discountPercent: '0' }, 0);
    expect(errors.discountPercent).toBeUndefined();
  });

  test('rejects whitespace-only quantity', () => {
    const errors = validateQuotationItem({ ...valid, quantity: '   ' }, 0);
    expect(errors.quantity).toBeDefined();
  });

  test('rejects whitespace-only unit rate', () => {
    const errors = validateQuotationItem({ ...valid, unitRate: '   ' }, 0);
    expect(errors.unitRate).toBeDefined();
  });
});

describe('validateQuotationForm — additional edge cases', () => {
  const validItem: QuotationItemFormData = {
    description: 'Work',
    quantity: '1',
    unitRate: '100',
    discountPercent: '',
  };
  const baseForm: QuotationFormData = {
    clientId: '',
    items: [validItem],
    notes: '',
    discountPercent: '',
  };

  test('accepts quotation discount of exactly 0', () => {
    const errors = validateQuotationForm({ ...baseForm, discountPercent: '0' });
    expect(errors.discountPercent).toBeUndefined();
  });

  test('accepts quotation discount of exactly 100', () => {
    const errors = validateQuotationForm({ ...baseForm, discountPercent: '100' });
    expect(errors.discountPercent).toBeUndefined();
  });

  test('rejects non-finite quotation discount (Infinity)', () => {
    const errors = validateQuotationForm({ ...baseForm, discountPercent: 'Infinity' });
    expect(errors.discountPercent).toBeDefined();
  });

  test('second item error does not suppress first item passing', () => {
    const badItem: QuotationItemFormData = { description: '', quantity: '1', unitRate: '100', discountPercent: '' };
    const errors = validateQuotationForm({ ...baseForm, items: [validItem, badItem] });
    // First item has no errors, second does
    expect(errors.items?.[0]).toBeDefined();
    expect(Object.keys(errors.items![0]!)).toHaveLength(0);
    expect(errors.items?.[1]?.description).toBeDefined();
    expect(isQuotationFormValid(errors)).toBe(false);
  });
});

// ── formatINR — additional edge cases ─────────────────────────────────────────

describe('formatINR — additional edge cases', () => {
  test('formats negative zero as positive zero', () => {
    // -0 is falsy but < 0 is false, so negative = false
    expect(formatINR(-0)).toBe('₹0.00');
  });

  test('formats exactly 1 rupee', () => {
    expect(formatINR(1)).toBe('₹1.00');
  });

  test('formats 0.01 (minimum positive value)', () => {
    expect(formatINR(0.01)).toBe('₹0.01');
  });

  test('formats exactly 10 lakh boundary', () => {
    expect(formatINR(1000000)).toBe('₹10,00,000.00');
  });

  test('formats exactly 1 crore', () => {
    expect(formatINR(10000000)).toBe('₹1,00,00,000.00');
  });
});
