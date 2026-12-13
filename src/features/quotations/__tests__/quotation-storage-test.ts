/**
 * Tests for quotation storage: CRUD, numbering, error types, immutability.
 *
 * AsyncStorage is auto-mocked by jest-expo's jest preset.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
    createQuotation,
    deleteQuotation,
    getQuotationById,
    getQuotations,
    getSequenceNumber,
    QuotationImmutableError,
    QuotationNotFoundError,
    QuotationValidationError,
    updateQuotation,
    updateQuotationStatus,
} from '../quotation-storage';
import type { QuotationFormData } from '../types';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeFormData(overrides?: Partial<QuotationFormData>): QuotationFormData {
  return {
    clientId: '',
    items: [
      {
        description: 'Web design',
        quantity: '2',
        unitRate: '5000',
        discountPercent: '',
      },
    ],
    notes: '',
    discountPercent: '',
    ...overrides,
  };
}

// Clear AsyncStorage between tests to keep them isolated.
beforeEach(async () => {
  await AsyncStorage.clear();
});

// ── createQuotation ───────────────────────────────────────────────────────────

describe('createQuotation', () => {
  test('creates a quotation and returns it with draft status', async () => {
    const q = await createQuotation(makeFormData(), null);
    expect(q.status).toBe('draft');
    expect(q.id).toBeTruthy();
  });

  test('assigns a quotation number in QTN-YYYY-NNNN format', async () => {
    const q = await createQuotation(makeFormData(), null);
    expect(q.quotationNumber).toMatch(/^QTN-\d{4}-\d{4}$/);
  });

  test('increments quotation number for each new quotation', async () => {
    const q1 = await createQuotation(makeFormData(), null);
    const q2 = await createQuotation(makeFormData(), null);
    const n1 = parseInt(q1.quotationNumber.split('-')[2], 10);
    const n2 = parseInt(q2.quotationNumber.split('-')[2], 10);
    expect(n2).toBe(n1 + 1);
  });

  test('computes correct totals', async () => {
    // 2 × 5000 = 10000, no discount
    const q = await createQuotation(makeFormData(), null);
    expect(q.subtotal).toBe(10000.00);
    expect(q.discountAmount).toBe(0);
    expect(q.grandTotal).toBe(10000.00);
  });

  test('applies quotation-level discount', async () => {
    // 2 × 5000 = 10000, 10% off → grandTotal = 9000
    const q = await createQuotation(makeFormData({ discountPercent: '10' }), null);
    expect(q.discountPercent).toBe(10);
    expect(q.discountAmount).toBe(1000.00);
    expect(q.grandTotal).toBe(9000.00);
  });

  test('stores client snapshot', async () => {
    const snapshot = {
      name: 'Amit Kumar',
      businessName: 'AK Designs',
      phone: '9876543210',
      email: 'amit@example.com',
      billingAddress: null,
      gstin: null,
    };
    const q = await createQuotation(makeFormData({ clientId: 'c1' }), snapshot);
    expect(q.clientSnapshot?.name).toBe('Amit Kumar');
    expect(q.clientId).toBe('c1');
  });

  test('throws QuotationValidationError for invalid data', async () => {
    const badData = makeFormData({ items: [] });
    await expect(createQuotation(badData, null)).rejects.toBeInstanceOf(
      QuotationValidationError
    );
  });

  test('throws QuotationValidationError for item with empty description', async () => {
    const badData = makeFormData({
      items: [{ description: '', quantity: '1', unitRate: '100', discountPercent: '' }],
    });
    await expect(createQuotation(badData, null)).rejects.toBeInstanceOf(
      QuotationValidationError
    );
  });

  test('throws QuotationValidationError for negative quantity', async () => {
    const badData = makeFormData({
      items: [{ description: 'Work', quantity: '-1', unitRate: '100', discountPercent: '' }],
    });
    await expect(createQuotation(badData, null)).rejects.toBeInstanceOf(
      QuotationValidationError
    );
  });
});

// ── getQuotations / getQuotationById ──────────────────────────────────────────

describe('getQuotations', () => {
  test('returns empty array when no quotations exist', async () => {
    const result = await getQuotations();
    expect(result).toEqual([]);
  });

  test('returns quotations sorted newest first', async () => {
    const q1 = await createQuotation(makeFormData(), null);
    const q2 = await createQuotation(makeFormData(), null);
    const all = await getQuotations();
    // Most recently created appears first
    expect(all[0].id).toBe(q2.id);
    expect(all[1].id).toBe(q1.id);
  });
});

describe('getQuotationById', () => {
  test('returns a quotation by id', async () => {
    const q = await createQuotation(makeFormData(), null);
    const found = await getQuotationById(q.id);
    expect(found.id).toBe(q.id);
  });

  test('throws QuotationNotFoundError for unknown id', async () => {
    await expect(getQuotationById('nonexistent')).rejects.toBeInstanceOf(
      QuotationNotFoundError
    );
  });
});

// ── updateQuotation ───────────────────────────────────────────────────────────

describe('updateQuotation', () => {
  test('updates a draft quotation', async () => {
    const q = await createQuotation(makeFormData(), null);
    const updatedData = makeFormData({
      items: [{ description: 'Branding', quantity: '1', unitRate: '8000', discountPercent: '' }],
    });
    const updated = await updateQuotation(q.id, updatedData, null);
    expect(updated.items[0].description).toBe('Branding');
    expect(updated.grandTotal).toBe(8000.00);
  });

  test('recalculates totals on update', async () => {
    const q = await createQuotation(makeFormData(), null);
    const updatedData = makeFormData({
      items: [{ description: 'Work', quantity: '3', unitRate: '1000', discountPercent: '10' }],
      discountPercent: '5',
    });
    // item total = 3 × 1000 × 0.9 = 2700; quotation 5% = 135; grand = 2565
    const updated = await updateQuotation(q.id, updatedData, null);
    expect(updated.subtotal).toBe(2700.00);
    expect(updated.discountAmount).toBe(135.00);
    expect(updated.grandTotal).toBe(2565.00);
  });

  test('throws QuotationNotFoundError for unknown id', async () => {
    await expect(
      updateQuotation('ghost', makeFormData(), null)
    ).rejects.toBeInstanceOf(QuotationNotFoundError);
  });

  test('throws QuotationImmutableError for non-draft quotation', async () => {
    const q = await createQuotation(makeFormData(), null);
    await updateQuotationStatus(q.id, 'sent');
    await expect(
      updateQuotation(q.id, makeFormData(), null)
    ).rejects.toBeInstanceOf(QuotationImmutableError);
  });

  test('throws QuotationValidationError for invalid update data', async () => {
    const q = await createQuotation(makeFormData(), null);
    await expect(
      updateQuotation(q.id, makeFormData({ items: [] }), null)
    ).rejects.toBeInstanceOf(QuotationValidationError);
  });
});

// ── deleteQuotation ───────────────────────────────────────────────────────────

describe('deleteQuotation', () => {
  test('removes a draft quotation', async () => {
    const q = await createQuotation(makeFormData(), null);
    await deleteQuotation(q.id);
    const all = await getQuotations();
    expect(all.find((x) => x.id === q.id)).toBeUndefined();
  });

  test('throws QuotationNotFoundError for unknown id', async () => {
    await expect(deleteQuotation('ghost')).rejects.toBeInstanceOf(
      QuotationNotFoundError
    );
  });

  test('throws QuotationImmutableError for non-draft quotation', async () => {
    const q = await createQuotation(makeFormData(), null);
    await updateQuotationStatus(q.id, 'accepted');
    await expect(deleteQuotation(q.id)).rejects.toBeInstanceOf(
      QuotationImmutableError
    );
  });
});

// ── updateQuotationStatus ─────────────────────────────────────────────────────

describe('updateQuotationStatus', () => {
  test('transitions draft to sent', async () => {
    const q = await createQuotation(makeFormData(), null);
    await updateQuotationStatus(q.id, 'sent');
    const updated = await getQuotationById(q.id);
    expect(updated.status).toBe('sent');
  });

  test('throws QuotationNotFoundError for unknown id', async () => {
    await expect(
      updateQuotationStatus('ghost', 'sent')
    ).rejects.toBeInstanceOf(QuotationNotFoundError);
  });
});

// ── getSequenceNumber ─────────────────────────────────────────────────────────

describe('getSequenceNumber', () => {
  test('returns 0 before any quotation is created', async () => {
    const seq = await getSequenceNumber();
    expect(seq).toBe(0);
  });

  test('returns current count after creating quotations', async () => {
    await createQuotation(makeFormData(), null);
    await createQuotation(makeFormData(), null);
    const seq = await getSequenceNumber();
    expect(seq).toBe(2);
  });
});

// ── Sequence corruption resilience ────────────────────────────────────────────

describe('sequence corruption resilience', () => {
  test('recovers from corrupt (non-numeric) sequence key', async () => {
    // Simulate corrupt storage
    await AsyncStorage.setItem('@quoteflow/quotation_sequence', 'corrupted');
    // Should not throw and should produce a valid quotation number
    const q = await createQuotation(makeFormData(), null);
    expect(q.quotationNumber).toMatch(/^QTN-\d{4}-\d{4}$/);
    // Sequence starts at 1 (0 + 1) since corrupt data is treated as 0
    expect(q.quotationNumber).toMatch(/^QTN-\d{4}-0001$/);
  });

  test('recovers from NaN sequence key', async () => {
    await AsyncStorage.setItem('@quoteflow/quotation_sequence', 'NaN');
    const q = await createQuotation(makeFormData(), null);
    expect(q.quotationNumber).toMatch(/^QTN-\d{4}-0001$/);
  });

  test('getSequenceNumber returns 0 for corrupt key', async () => {
    await AsyncStorage.setItem('@quoteflow/quotation_sequence', 'bad');
    const seq = await getSequenceNumber();
    expect(seq).toBe(0);
  });
});

// ── Client snapshot independence ──────────────────────────────────────────────

describe('client snapshot independence', () => {
  test('snapshot is preserved when no client is attached', async () => {
    const q = await createQuotation(makeFormData({ clientId: '' }), null);
    expect(q.clientSnapshot).toBeNull();
    expect(q.clientId).toBeNull();
  });

  test('snapshot reflects values at creation time, not client current state', async () => {
    const originalSnapshot = {
      name: 'Original Name',
      businessName: 'Original Co',
      phone: '9876543210',
      email: null,
      billingAddress: null,
      gstin: null,
    };
    const q = await createQuotation(
      makeFormData({ clientId: 'client-1' }),
      originalSnapshot
    );
    // Simulate client being updated after quotation creation by passing new snapshot on update
    // The original quotation should still hold the old snapshot
    const retrieved = await getQuotationById(q.id);
    expect(retrieved.clientSnapshot?.name).toBe('Original Name');
    expect(retrieved.clientSnapshot?.businessName).toBe('Original Co');
  });

  test('updating a quotation replaces snapshot with new values', async () => {
    const q = await createQuotation(
      makeFormData({ clientId: 'c1' }),
      { name: 'Old Name', businessName: null, phone: '9876543210', email: null, billingAddress: null, gstin: null }
    );
    const newSnapshot = {
      name: 'New Name',
      businessName: 'New Co',
      phone: '9876543210',
      email: null,
      billingAddress: null,
      gstin: null,
    };
    const updated = await updateQuotation(q.id, makeFormData({ clientId: 'c1' }), newSnapshot);
    expect(updated.clientSnapshot?.name).toBe('New Name');
  });
});

// ── Quotation number preservation on update ───────────────────────────────────

describe('quotation number preservation', () => {
  test('quotation number is unchanged after editing a draft', async () => {
    const q = await createQuotation(makeFormData(), null);
    const originalNumber = q.quotationNumber;
    const updated = await updateQuotation(
      q.id,
      makeFormData({ items: [{ description: 'New item', quantity: '1', unitRate: '100', discountPercent: '' }] }),
      null
    );
    expect(updated.quotationNumber).toBe(originalNumber);
  });
});

// ── Boundary values ───────────────────────────────────────────────────────────

describe('boundary values in storage', () => {
  test('creates quotation with quantity exactly at MAX_QUANTITY (10,000,000)', async () => {
    const data = makeFormData({
      items: [{ description: 'Bulk order', quantity: '10000000', unitRate: '1', discountPercent: '' }],
    });
    const q = await createQuotation(data, null);
    expect(q.items[0].quantity).toBe(10_000_000);
    expect(q.grandTotal).toBe(10_000_000);
  });

  test('creates quotation with zero unit rate', async () => {
    const data = makeFormData({
      items: [{ description: 'Free item', quantity: '1', unitRate: '0', discountPercent: '' }],
    });
    const q = await createQuotation(data, null);
    expect(q.grandTotal).toBe(0);
    expect(q.subtotal).toBe(0);
  });

  test('creates quotation with 100% item discount (zero total)', async () => {
    const data = makeFormData({
      items: [{ description: 'Fully discounted', quantity: '1', unitRate: '1000', discountPercent: '100' }],
    });
    const q = await createQuotation(data, null);
    expect(q.items[0].total).toBe(0);
    expect(q.grandTotal).toBe(0);
  });

  test('notes trimmed and stored as null when blank', async () => {
    const q = await createQuotation(makeFormData({ notes: '   ' }), null);
    expect(q.notes).toBeNull();
  });

  test('notes stored when non-empty', async () => {
    const q = await createQuotation(makeFormData({ notes: 'Valid after 30 days.' }), null);
    expect(q.notes).toBe('Valid after 30 days.');
  });
});
