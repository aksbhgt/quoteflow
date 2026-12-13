/**
 * Invoice Validation — Automated Tests
 *
 * Covers:
 *   - validateGSTIN (structural format, state code, empty)
 *   - stateCodeFromGSTIN
 *   - validateHSNSAC
 *   - validateStateCode
 *   - validateGSTRate
 *   - permittedDocumentTypes / validateDocumentTypeEligibility
 *   - validateInvoiceItem (all fields, supply treatment rules)
 *   - validateInvoiceForm (full form, notes/terms length)
 *   - isInvoiceFormValid / firstInvoiceFormError
 */

import type { InvoiceFormData, InvoiceItemFormData } from '../types';
import {
    firstInvoiceFormError,
    isInvoiceFormValid,
    MAX_NOTES_LENGTH,
    MAX_TERMS_LENGTH,
    permittedDocumentTypes,
    stateCodeFromGSTIN,
    validateDocumentTypeEligibility,
    validateGSTIN,
    validateGSTRate,
    validateHSNSAC,
    validateInvoiceForm,
    validateInvoiceItem,
    validateStateCode,
} from '../validation';

// ─── validateGSTIN ────────────────────────────────────────────────────────────

describe('validateGSTIN', () => {
  test('empty string → valid (optional field)', () => {
    expect(validateGSTIN('')).toBeNull();
  });

  test('whitespace-only → valid', () => {
    expect(validateGSTIN('   ')).toBeNull();
  });

  test('valid GSTIN Maharashtra', () => {
    expect(validateGSTIN('27AABCU9603R1ZM')).toBeNull();
  });

  test('valid GSTIN Delhi', () => {
    expect(validateGSTIN('07AAACB1234A1Z5')).toBeNull();
  });

  test('valid GSTIN Karnataka', () => {
    expect(validateGSTIN('29GGGGG1314R9Z6')).toBeNull();
  });

  test('lowercase input is accepted (auto-uppercased)', () => {
    expect(validateGSTIN('27aabcu9603r1zm')).toBeNull();
  });

  test('too short → invalid', () => {
    expect(validateGSTIN('27AABCU9603R1Z')).not.toBeNull();
  });

  test('too long → invalid', () => {
    expect(validateGSTIN('27AABCU9603R1ZMX')).not.toBeNull();
  });

  test('invalid state code (00) → invalid', () => {
    expect(validateGSTIN('00AABCU9603R1ZM')).not.toBeNull();
  });

  test('invalid state code (99) → invalid', () => {
    expect(validateGSTIN('99AABCU9603R1ZM')).not.toBeNull();
  });

  test('state code 97 (Other Territory) → valid', () => {
    expect(validateGSTIN('97AABCU9603R1ZM')).toBeNull();
  });

  test('missing Z at position 14 → invalid', () => {
    // Replace Z with X
    expect(validateGSTIN('27AABCU9603R1XM')).not.toBeNull();
  });

  test('spaces inside → invalid', () => {
    expect(validateGSTIN('27 AABCU9603R1ZM')).not.toBeNull();
  });

  test('special characters → invalid', () => {
    expect(validateGSTIN('27AABCU9603R1Z!')).not.toBeNull();
  });
});

// ─── stateCodeFromGSTIN ───────────────────────────────────────────────────────

describe('stateCodeFromGSTIN', () => {
  test('valid GSTIN → returns first two digits', () => {
    expect(stateCodeFromGSTIN('27AABCU9603R1ZM')).toBe('27');
  });

  test('invalid GSTIN → null', () => {
    expect(stateCodeFromGSTIN('invalid')).toBeNull();
  });

  test('empty string → null', () => {
    expect(stateCodeFromGSTIN('')).toBeNull();
  });

  test('Karnataka GSTIN → "29"', () => {
    expect(stateCodeFromGSTIN('29GGGGG1314R9Z6')).toBe('29');
  });
});

// ─── validateHSNSAC ───────────────────────────────────────────────────────────

describe('validateHSNSAC', () => {
  test('empty → valid (optional)', () => {
    expect(validateHSNSAC('')).toBeNull();
  });

  test('4 digits → valid', () => {
    expect(validateHSNSAC('9983')).toBeNull();
  });

  test('6 digits → valid', () => {
    expect(validateHSNSAC('847130')).toBeNull();
  });

  test('8 digits → valid', () => {
    expect(validateHSNSAC('84713000')).toBeNull();
  });

  test('3 digits → invalid (too short)', () => {
    expect(validateHSNSAC('999')).not.toBeNull();
  });

  test('9 digits → invalid (too long)', () => {
    expect(validateHSNSAC('123456789')).not.toBeNull();
  });

  test('letters → invalid', () => {
    expect(validateHSNSAC('9983A')).not.toBeNull();
  });

  test('trailing space is trimmed before check → treated as valid 4-digit code', () => {
    // validateHSNSAC trims input; '9983 '.trim() = '9983' which is valid.
    // This is intentional — trailing whitespace from TextInput is normalised.
    expect(validateHSNSAC('9983 ')).toBeNull();
  });

  test('embedded space → invalid (not trimmed away)', () => {
    expect(validateHSNSAC('99 83')).not.toBeNull();
  });
});

// ─── validateStateCode ────────────────────────────────────────────────────────

describe('validateStateCode', () => {
  test('empty → error (required)', () => {
    expect(validateStateCode('')).not.toBeNull();
  });

  test('valid code 27 (Maharashtra) → null', () => {
    expect(validateStateCode('27')).toBeNull();
  });

  test('valid code 29 (Karnataka) → null', () => {
    expect(validateStateCode('29')).toBeNull();
  });

  test('valid code 97 (Other Territory) → null', () => {
    expect(validateStateCode('97')).toBeNull();
  });

  test('invalid code 00 → error', () => {
    expect(validateStateCode('00')).not.toBeNull();
  });

  test('invalid code 99 → error', () => {
    expect(validateStateCode('99')).not.toBeNull();
  });

  test('single digit → error', () => {
    expect(validateStateCode('7')).not.toBeNull();
  });

  test('state name instead of code → error', () => {
    expect(validateStateCode('Maharashtra')).not.toBeNull();
  });
});

// ─── validateGSTRate ─────────────────────────────────────────────────────────

describe('validateGSTRate', () => {
  test('empty → error', () => {
    expect(validateGSTRate('')).not.toBeNull();
  });

  test('0% → valid', () => {
    expect(validateGSTRate('0')).toBeNull();
  });

  test('5% → valid', () => {
    expect(validateGSTRate('5')).toBeNull();
  });

  test('12% → valid', () => {
    expect(validateGSTRate('12')).toBeNull();
  });

  test('18% → valid', () => {
    expect(validateGSTRate('18')).toBeNull();
  });

  test('28% → valid', () => {
    expect(validateGSTRate('28')).toBeNull();
  });

  test('0.1% → valid', () => {
    expect(validateGSTRate('0.1')).toBeNull();
  });

  test('0.25% → valid', () => {
    expect(validateGSTRate('0.25')).toBeNull();
  });

  test('15% (not a GST rate) → error', () => {
    expect(validateGSTRate('15')).not.toBeNull();
  });

  test('20% → error', () => {
    expect(validateGSTRate('20')).not.toBeNull();
  });

  test('-1% → error', () => {
    expect(validateGSTRate('-1')).not.toBeNull();
  });

  test('abc → error', () => {
    expect(validateGSTRate('abc')).not.toBeNull();
  });
});

// ─── permittedDocumentTypes / validateDocumentTypeEligibility ─────────────────

describe('permittedDocumentTypes', () => {
  test('regular → tax_invoice and bill_of_supply', () => {
    const types = permittedDocumentTypes('regular');
    expect(types).toContain('tax_invoice');
    expect(types).toContain('bill_of_supply');
    expect(types).not.toContain('non_gst_invoice');
  });

  test('composition → bill_of_supply only', () => {
    const types = permittedDocumentTypes('composition');
    expect(types).toEqual(['bill_of_supply']);
  });

  test('unregistered → non_gst_invoice only', () => {
    const types = permittedDocumentTypes('unregistered');
    expect(types).toEqual(['non_gst_invoice']);
  });
});

describe('validateDocumentTypeEligibility', () => {
  test('regular + tax_invoice → permitted', () => {
    expect(validateDocumentTypeEligibility('tax_invoice', 'regular')).toBeNull();
  });

  test('regular + bill_of_supply → permitted', () => {
    expect(validateDocumentTypeEligibility('bill_of_supply', 'regular')).toBeNull();
  });

  test('regular + non_gst_invoice → not permitted', () => {
    expect(validateDocumentTypeEligibility('non_gst_invoice', 'regular')).not.toBeNull();
  });

  test('composition + bill_of_supply → permitted', () => {
    expect(validateDocumentTypeEligibility('bill_of_supply', 'composition')).toBeNull();
  });

  test('composition + tax_invoice → not permitted', () => {
    expect(validateDocumentTypeEligibility('tax_invoice', 'composition')).not.toBeNull();
  });

  test('unregistered + non_gst_invoice → permitted', () => {
    expect(validateDocumentTypeEligibility('non_gst_invoice', 'unregistered')).toBeNull();
  });

  test('unregistered + tax_invoice → not permitted', () => {
    expect(validateDocumentTypeEligibility('tax_invoice', 'unregistered')).not.toBeNull();
  });
});

// ─── validateInvoiceItem ──────────────────────────────────────────────────────

function makeItemData(overrides: Partial<InvoiceItemFormData> = {}): InvoiceItemFormData {
  return {
    description: 'Web design',
    hsnSac: '',
    quantity: '2',
    unitRate: '5000',
    discountPercent: '',
    supplyTreatment: 'taxable',
    gstRatePercent: '18',
    ...overrides,
  };
}

describe('validateInvoiceItem', () => {
  test('valid item → no errors', () => {
    const errors = validateInvoiceItem(makeItemData(), 0, 'tax_invoice');
    expect(Object.keys(errors).length).toBe(0);
  });

  test('empty description → error', () => {
    const errors = validateInvoiceItem(makeItemData({ description: '' }), 0, 'tax_invoice');
    expect(errors.description).toBeDefined();
  });

  test('description over 300 chars → error', () => {
    const errors = validateInvoiceItem(makeItemData({ description: 'a'.repeat(301) }), 0, 'tax_invoice');
    expect(errors.description).toBeDefined();
  });

  test('description exactly 300 chars → valid', () => {
    const errors = validateInvoiceItem(makeItemData({ description: 'a'.repeat(300) }), 0, 'tax_invoice');
    expect(errors.description).toBeUndefined();
  });

  test('empty quantity → error', () => {
    const errors = validateInvoiceItem(makeItemData({ quantity: '' }), 0, 'tax_invoice');
    expect(errors.quantity).toBeDefined();
  });

  test('zero quantity → error', () => {
    const errors = validateInvoiceItem(makeItemData({ quantity: '0' }), 0, 'tax_invoice');
    expect(errors.quantity).toBeDefined();
  });

  test('negative quantity → error', () => {
    const errors = validateInvoiceItem(makeItemData({ quantity: '-1' }), 0, 'tax_invoice');
    expect(errors.quantity).toBeDefined();
  });

  test('non-numeric quantity → error', () => {
    const errors = validateInvoiceItem(makeItemData({ quantity: 'abc' }), 0, 'tax_invoice');
    expect(errors.quantity).toBeDefined();
  });

  test('empty unit rate → error', () => {
    const errors = validateInvoiceItem(makeItemData({ unitRate: '' }), 0, 'tax_invoice');
    expect(errors.unitRate).toBeDefined();
  });

  test('negative unit rate → error', () => {
    const errors = validateInvoiceItem(makeItemData({ unitRate: '-1' }), 0, 'tax_invoice');
    expect(errors.unitRate).toBeDefined();
  });

  test('zero unit rate → valid (free items are allowed)', () => {
    const errors = validateInvoiceItem(makeItemData({ unitRate: '0' }), 0, 'tax_invoice');
    expect(errors.unitRate).toBeUndefined();
  });

  test('discount > 100 → error', () => {
    const errors = validateInvoiceItem(makeItemData({ discountPercent: '101' }), 0, 'tax_invoice');
    expect(errors.discountPercent).toBeDefined();
  });

  test('discount = 100 → valid', () => {
    const errors = validateInvoiceItem(makeItemData({ discountPercent: '100' }), 0, 'tax_invoice');
    expect(errors.discountPercent).toBeUndefined();
  });

  test('negative discount → error', () => {
    const errors = validateInvoiceItem(makeItemData({ discountPercent: '-5' }), 0, 'tax_invoice');
    expect(errors.discountPercent).toBeDefined();
  });

  test('non_gst on tax_invoice → supply treatment error', () => {
    const errors = validateInvoiceItem(
      makeItemData({ supplyTreatment: 'non_gst' }),
      0,
      'tax_invoice'
    );
    expect(errors.supplyTreatment).toBeDefined();
  });

  test('non_gst on bill_of_supply → no supply treatment error', () => {
    const errors = validateInvoiceItem(
      makeItemData({ supplyTreatment: 'non_gst', gstRatePercent: '0' }),
      0,
      'bill_of_supply'
    );
    expect(errors.supplyTreatment).toBeUndefined();
  });

  test('taxable with invalid GST rate → error', () => {
    const errors = validateInvoiceItem(
      makeItemData({ gstRatePercent: '15' }),
      0,
      'tax_invoice'
    );
    expect(errors.gstRatePercent).toBeDefined();
  });

  test('taxable with valid GST rate 28% → no error', () => {
    const errors = validateInvoiceItem(
      makeItemData({ gstRatePercent: '28' }),
      0,
      'tax_invoice'
    );
    expect(errors.gstRatePercent).toBeUndefined();
  });

  test('exempt with rate=0 → no error', () => {
    const errors = validateInvoiceItem(
      makeItemData({ supplyTreatment: 'exempt', gstRatePercent: '0' }),
      0,
      'bill_of_supply'
    );
    expect(errors.gstRatePercent).toBeUndefined();
  });

  test('exempt with non-zero rate → rate error', () => {
    const errors = validateInvoiceItem(
      makeItemData({ supplyTreatment: 'exempt', gstRatePercent: '18' }),
      0,
      'bill_of_supply'
    );
    expect(errors.gstRatePercent).toBeDefined();
  });

  test('invalid HSN/SAC → error', () => {
    const errors = validateInvoiceItem(makeItemData({ hsnSac: '99' }), 0, 'tax_invoice');
    expect(errors.hsnSac).toBeDefined();
  });

  test('valid HSN/SAC → no error', () => {
    const errors = validateInvoiceItem(makeItemData({ hsnSac: '9983' }), 0, 'tax_invoice');
    expect(errors.hsnSac).toBeUndefined();
  });
});

// ─── validateInvoiceForm ──────────────────────────────────────────────────────

function makeFormData(overrides: Partial<InvoiceFormData> = {}): InvoiceFormData {
  return {
    documentType: 'tax_invoice',
    clientId: '',
    placeOfSupply: '27',
    items: [makeItemData()],
    notes: '',
    terms: '',
    ...overrides,
  };
}

describe('validateInvoiceForm', () => {
  test('valid form → no errors', () => {
    const errors = validateInvoiceForm(makeFormData(), 'regular');
    expect(isInvoiceFormValid(errors)).toBe(true);
  });

  test('empty items list → itemList error', () => {
    const errors = validateInvoiceForm(makeFormData({ items: [] }), 'regular');
    expect(errors.itemList).toBeDefined();
  });

  test('invalid place of supply → placeOfSupply error', () => {
    const errors = validateInvoiceForm(makeFormData({ placeOfSupply: '' }), 'regular');
    expect(errors.placeOfSupply).toBeDefined();
  });

  test('composition + tax_invoice → documentType error', () => {
    const errors = validateInvoiceForm(makeFormData({ documentType: 'tax_invoice' }), 'composition');
    expect(errors.documentType).toBeDefined();
  });

  test('composition + bill_of_supply → no error', () => {
    const errors = validateInvoiceForm(makeFormData({ documentType: 'bill_of_supply', items: [makeItemData({ supplyTreatment: 'exempt', gstRatePercent: '0' })] }), 'composition');
    expect(errors.documentType).toBeUndefined();
  });

  test('notes over MAX_NOTES_LENGTH → notes error', () => {
    const errors = validateInvoiceForm(
      makeFormData({ notes: 'x'.repeat(MAX_NOTES_LENGTH + 1) }),
      'regular'
    );
    expect(errors.notes).toBeDefined();
  });

  test('notes exactly MAX_NOTES_LENGTH → valid', () => {
    const errors = validateInvoiceForm(
      makeFormData({ notes: 'x'.repeat(MAX_NOTES_LENGTH) }),
      'regular'
    );
    expect(errors.notes).toBeUndefined();
  });

  test('terms over MAX_TERMS_LENGTH → terms error', () => {
    const errors = validateInvoiceForm(
      makeFormData({ terms: 'y'.repeat(MAX_TERMS_LENGTH + 1) }),
      'regular'
    );
    expect(errors.terms).toBeDefined();
  });

  test('item with invalid data propagates into items array', () => {
    const errors = validateInvoiceForm(
      makeFormData({ items: [makeItemData({ quantity: '-1' })] }),
      'regular'
    );
    expect(errors.items?.[0]?.quantity).toBeDefined();
  });
});

// ─── isInvoiceFormValid ───────────────────────────────────────────────────────

describe('isInvoiceFormValid', () => {
  test('no errors → true', () => {
    expect(isInvoiceFormValid({})).toBe(true);
  });

  test('documentType error → false', () => {
    expect(isInvoiceFormValid({ documentType: 'Not permitted' })).toBe(false);
  });

  test('placeOfSupply error → false', () => {
    expect(isInvoiceFormValid({ placeOfSupply: 'Required' })).toBe(false);
  });

  test('itemList error → false', () => {
    expect(isInvoiceFormValid({ itemList: 'Add at least one' })).toBe(false);
  });

  test('items errors → false', () => {
    expect(isInvoiceFormValid({ items: [{ description: 'Required' }] })).toBe(false);
  });

  test('items array with all empty errors → true', () => {
    expect(isInvoiceFormValid({ items: [{}, {}] })).toBe(true);
  });

  test('notes error → false', () => {
    expect(isInvoiceFormValid({ notes: 'Too long' })).toBe(false);
  });
});

// ─── firstInvoiceFormError ────────────────────────────────────────────────────

describe('firstInvoiceFormError', () => {
  test('no errors → null', () => {
    expect(firstInvoiceFormError({})).toBeNull();
  });

  test('documentType → returns that message', () => {
    expect(firstInvoiceFormError({ documentType: 'Not allowed' })).toBe('Not allowed');
  });

  test('placeOfSupply → returns that message', () => {
    expect(firstInvoiceFormError({ placeOfSupply: 'Required' })).toBe('Required');
  });

  test('itemList → returns itemList message', () => {
    expect(firstInvoiceFormError({ itemList: 'Add items' })).toBe('Add items');
  });

  test('item field error → returns first item error', () => {
    const result = firstInvoiceFormError({ items: [{}, { quantity: 'Enter a number' }] });
    expect(result).toBe('Enter a number');
  });

  test('notes error → returns notes message', () => {
    expect(firstInvoiceFormError({ notes: 'Too long' })).toBe('Too long');
  });
});
