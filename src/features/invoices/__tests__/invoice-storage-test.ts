/**
 * Invoice Storage — Automated Tests
 *
 * Covers:
 *   - financialYearForDate / currentFinancialYear
 *   - CRUD: create, getById, update, delete
 *   - Immutability: edit/delete non-drafts rejected
 *   - Finalization: number format, sequence, immutability after finalize
 *   - Cancellation: status, retains number, cannot re-cancel, draft cannot cancel
 *   - Numbering: never reused (including cancelled), financial-year transitions
 *   - Sequence corruption guard
 *   - Quotation conversion: sourceQuotationId set, quotation unmodified
 *   - getInvoices: sorted descending by createdAt
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  InvoiceCancelledError,
  InvoiceImmutableError,
  InvoiceNotFoundError,
  InvoiceSequenceCorruptionError,
  InvoiceSequenceExhaustedError,
  InvoiceValidationError,
  cancelInvoice,
  convertQuotationToInvoice,
  createInvoice,
  deleteInvoice,
  finalizeInvoice,
  financialYearForDate,
  getInvoiceById,
  getInvoices,
  getSequenceMap,
  updateInvoice,
} from '../invoice-storage';
import type {
  GSTRegistrationStatus,
  InvoiceFormData,
  SupplierSnapshot,
} from '../types';
import type { ClientSnapshot, Quotation } from '../../quotations/types';
import type { InvoiceFormErrors } from '../validation';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SUPPLIER: SupplierSnapshot = {
  name: 'Test Supplier',
  businessName: 'Test Co',
  gstin: '27AABCU9603R1ZM',
  address: '123 Main St, Mumbai',
  stateCode: '27',
};

const CLIENT: ClientSnapshot = {
  name: 'Test Client',
  businessName: 'Client Pvt Ltd',
  phone: '9876543210',
  email: 'client@test.com',
  billingAddress: null,
  gstin: null,
};

function makeFormData(overrides: Partial<InvoiceFormData> = {}): InvoiceFormData {
  return {
    documentType: 'tax_invoice',
    clientId: 'client-1',
    placeOfSupply: '27',
    items: [
      {
        description: 'Software development',
        hsnSac: '9983',
        quantity: '1',
        unitRate: '10000',
        discountPercent: '',
        supplyTreatment: 'taxable',
        gstRatePercent: '18',
      },
    ],
    notes: 'Test note',
    terms: '',
    ...overrides,
  };
}

function makeQuotation(overrides: Partial<Quotation> = {}): Quotation {
  return {
    id: 'quot-1',
    quotationNumber: 'QTN-2025-0001',
    status: 'sent',
    clientId: 'client-1',
    clientSnapshot: CLIENT,
    items: [
      {
        id: 'item-1',
        description: 'UI design',
        quantity: 2,
        unitRate: 5000,
        discountPercent: 0,
        total: 10000,
      },
    ],
    notes: 'Original quotation note',
    subtotal: 10000,
    discountPercent: 0,
    discountAmount: 0,
    grandTotal: 10000,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

async function mutateStoredInvoice(
  id: string,
  mutate: (invoice: Record<string, unknown>) => void
): Promise<void> {
  const raw = await AsyncStorage.getItem('@quoteflow/invoices');
  const invoices = JSON.parse(raw ?? '[]') as Record<string, unknown>[];
  const invoice = invoices.find((candidate) => candidate.id === id);
  if (!invoice) throw new Error('Test invoice not found in storage.');
  mutate(invoice);
  await AsyncStorage.setItem('@quoteflow/invoices', JSON.stringify(invoices));
}

async function expectFinalizationValidationFailure(
  id: string,
  registrationStatus: GSTRegistrationStatus,
  fieldErrors: Partial<InvoiceFormErrors>
): Promise<void> {
  const before = await getInvoiceById(id);

  await expect(finalizeInvoice(id, registrationStatus)).rejects.toMatchObject({
    name: 'InvoiceValidationError',
    fieldErrors,
  });
  expect(await getSequenceMap()).toEqual({});
  await expect(getInvoiceById(id)).resolves.toEqual(before);
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

// ─── financialYearForDate ─────────────────────────────────────────────────────

describe('financialYearForDate', () => {
  test('April 1 is start of new FY', () => {
    expect(financialYearForDate(new Date('2025-04-01'))).toBe('2025-26');
  });

  test('March 31 is end of previous FY', () => {
    expect(financialYearForDate(new Date('2026-03-31'))).toBe('2025-26');
  });

  test('January → still previous FY', () => {
    expect(financialYearForDate(new Date('2026-01-15'))).toBe('2025-26');
  });

  test('April → new FY', () => {
    expect(financialYearForDate(new Date('2026-04-01'))).toBe('2026-27');
  });

  test('December → current calendar year FY', () => {
    expect(financialYearForDate(new Date('2025-12-01'))).toBe('2025-26');
  });

  test('FY string format is YYYY-YY', () => {
    const fy = financialYearForDate(new Date('2025-06-15'));
    expect(fy).toMatch(/^\d{4}-\d{2}$/);
  });
});

// ─── CRUD: create / getInvoices / getInvoiceById ───────────────────────────────

describe('createInvoice', () => {
  test('creates a draft invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    expect(inv.status).toBe('draft');
    expect(inv.invoiceNumber).toBeNull();
    expect(inv.financialYear).toBeNull();
    expect(inv.id).toBeTruthy();
  });

  test('intra-state: isInterState = false when supplier code matches placeOfSupply', async () => {
    // SUPPLIER stateCode = '27', placeOfSupply = '27'
    const inv = await createInvoice(makeFormData({ placeOfSupply: '27' }), SUPPLIER, CLIENT, 'regular');
    expect(inv.isInterState).toBe(false);
  });

  test('inter-state: isInterState = true when codes differ', async () => {
    const inv = await createInvoice(makeFormData({ placeOfSupply: '29' }), SUPPLIER, CLIENT, 'regular');
    expect(inv.isInterState).toBe(true);
  });

  test('rejects a missing supplier state code', async () => {
    const noStateSup = { ...SUPPLIER, stateCode: null };
    await expect(
      createInvoice(makeFormData(), noStateSup, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceValidationError);
  });

  test('registered profiles require a supplier GSTIN', async () => {
    const noGstinSupplier = { ...SUPPLIER, gstin: null };
    await expect(
      createInvoice(makeFormData(), noGstinSupplier, CLIENT, 'regular')
    ).rejects.toMatchObject({
      name: 'InvoiceValidationError',
      fieldErrors: { supplier: 'A GSTIN is required for this registration status.' },
    });
  });

  test('rejects an invalid supplier state code', async () => {
    const invalidStateSupplier = { ...SUPPLIER, stateCode: '99' };
    await expect(
      createInvoice(makeFormData(), invalidStateSupplier, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceValidationError);
  });

  test('rejects supplier state code that disagrees with GSTIN', async () => {
    const mismatchSupplier = { ...SUPPLIER, stateCode: '29' };
    await expect(
      createInvoice(makeFormData(), mismatchSupplier, CLIENT, 'regular')
    ).rejects.toMatchObject({
      name: 'InvoiceValidationError',
      fieldErrors: { supplier: 'Supplier state code must match the GSTIN.' },
    });
  });

  test('rejects missing and invalid place of supply', async () => {
    for (const placeOfSupply of ['', '99']) {
      await expect(
        createInvoice(
          makeFormData({ placeOfSupply }),
          SUPPLIER,
          CLIENT,
          'regular'
        )
      ).rejects.toBeInstanceOf(InvoiceValidationError);
    }
  });

  test('clientSnapshot stored on invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    expect(inv.clientSnapshot?.name).toBe('Test Client');
  });

  test('notes trimmed and stored', async () => {
    const inv = await createInvoice(makeFormData({ notes: '  hello  ' }), SUPPLIER, CLIENT, 'regular');
    expect(inv.notes).toBe('hello');
  });

  test('empty notes → null', async () => {
    const inv = await createInvoice(makeFormData({ notes: '' }), SUPPLIER, CLIENT, 'regular');
    expect(inv.notes).toBeNull();
  });

  test('taxSummary computed correctly', async () => {
    // 1 × 10000 × 18% = 1800 tax; intra-state → CGST=900, SGST=900
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    expect(inv.taxSummary.taxableTotal).toBe(10000);
    expect(inv.taxSummary.totalCgst).toBe(900);
    expect(inv.taxSummary.totalSgst).toBe(900);
    expect(inv.taxSummary.totalIgst).toBe(0);
    expect(inv.taxSummary.grandTotal).toBe(11800);
  });

  test('inter-state tax uses IGST instead of CGST and SGST', async () => {
    const inv = await createInvoice(
      makeFormData({ placeOfSupply: '29' }),
      SUPPLIER,
      CLIENT,
      'regular'
    );
    expect(inv.taxSummary.totalIgst).toBe(1800);
    expect(inv.taxSummary.totalCgst).toBe(0);
    expect(inv.taxSummary.totalSgst).toBe(0);
  });

  test('throws InvoiceValidationError for invalid form data', async () => {
    await expect(
      createInvoice(makeFormData({ items: [] }), SUPPLIER, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceValidationError);
  });

  test('throws InvoiceValidationError for wrong doc type for registration', async () => {
    await expect(
      createInvoice(makeFormData({ documentType: 'tax_invoice' }), SUPPLIER, CLIENT, 'composition')
    ).rejects.toBeInstanceOf(InvoiceValidationError);
  });
});

describe('getInvoices', () => {
  test('returns empty array when none exist', async () => {
    expect(await getInvoices()).toEqual([]);
  });

  test('returns all invoices', async () => {
    await createInvoice(makeFormData({ notes: 'first' }), SUPPLIER, CLIENT, 'regular');
    await createInvoice(makeFormData({ notes: 'second' }), SUPPLIER, CLIENT, 'regular');
    expect((await getInvoices()).length).toBe(2);
  });

  test('sorted by createdAt descending (newest first)', async () => {
    const a = await createInvoice(makeFormData({ notes: 'a' }), SUPPLIER, CLIENT, 'regular');
    // small delay to ensure different timestamps
    await new Promise((r) => setTimeout(r, 5));
    const b = await createInvoice(makeFormData({ notes: 'b' }), SUPPLIER, CLIENT, 'regular');
    const list = await getInvoices();
    expect(list[0].id).toBe(b.id);
    expect(list[1].id).toBe(a.id);
  });
});

describe('getInvoiceById', () => {
  test('returns existing invoice', async () => {
    const created = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const fetched = await getInvoiceById(created.id);
    expect(fetched.id).toBe(created.id);
  });

  test('throws InvoiceNotFoundError for unknown id', async () => {
    await expect(getInvoiceById('nonexistent')).rejects.toBeInstanceOf(InvoiceNotFoundError);
  });
});

// ─── updateInvoice ────────────────────────────────────────────────────────────

describe('updateInvoice', () => {
  test('updates a draft invoice', async () => {
    const inv = await createInvoice(makeFormData({ notes: 'old' }), SUPPLIER, CLIENT, 'regular');
    const updated = await updateInvoice(inv.id, makeFormData({ notes: 'new' }), SUPPLIER, CLIENT, 'regular');
    expect(updated.notes).toBe('new');
  });

  test('recalculates taxSummary on update', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const newData = makeFormData({
      items: [{
        description: 'Double rate',
        hsnSac: '',
        quantity: '1',
        unitRate: '20000',
        discountPercent: '',
        supplyTreatment: 'taxable',
        gstRatePercent: '18',
      }],
    });
    const updated = await updateInvoice(inv.id, newData, SUPPLIER, CLIENT, 'regular');
    expect(updated.taxSummary.taxableTotal).toBe(20000);
    expect(updated.taxSummary.grandTotal).toBe(23600);
  });

  test('throws InvoiceNotFoundError for unknown id', async () => {
    await expect(
      updateInvoice('nonexistent', makeFormData(), SUPPLIER, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceNotFoundError);
  });

  test('throws InvoiceImmutableError for finalized invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await expect(
      updateInvoice(inv.id, makeFormData(), SUPPLIER, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceImmutableError);
  });

  test('throws InvoiceImmutableError for cancelled invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await cancelInvoice(inv.id);
    await expect(
      updateInvoice(inv.id, makeFormData(), SUPPLIER, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceImmutableError);
  });
});

// ─── deleteInvoice ────────────────────────────────────────────────────────────

describe('deleteInvoice', () => {
  test('deletes a draft', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await deleteInvoice(inv.id);
    expect(await getInvoices()).toEqual([]);
  });

  test('throws InvoiceNotFoundError for unknown id', async () => {
    await expect(deleteInvoice('nonexistent')).rejects.toBeInstanceOf(InvoiceNotFoundError);
  });

  test('throws InvoiceImmutableError for finalized invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await expect(deleteInvoice(inv.id)).rejects.toBeInstanceOf(InvoiceImmutableError);
  });

  test('throws InvoiceImmutableError for cancelled invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await cancelInvoice(inv.id);
    await expect(deleteInvoice(inv.id)).rejects.toBeInstanceOf(InvoiceImmutableError);
  });
});

// ─── finalizeInvoice ──────────────────────────────────────────────────────────

describe('finalizeInvoice', () => {
  test('allocates an invoice number', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalized = await finalizeInvoice(inv.id, 'regular');
    expect(finalized.invoiceNumber).toBeTruthy();
    expect(finalized.status).toBe('finalized');
  });

  test('invoice number format is INV-YYYY-YY-NNNN', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalized = await finalizeInvoice(inv.id, 'regular');
    expect(finalized.invoiceNumber).toMatch(/^INV-\d{4}-\d{2}-\d{4}$/);
  });

  test('financialYear is set on finalization', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalized = await finalizeInvoice(inv.id, 'regular');
    expect(finalized.financialYear).toMatch(/^\d{4}-\d{2}$/);
  });

  test('finalizedAt timestamp is set', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalized = await finalizeInvoice(inv.id, 'regular');
    expect(finalized.finalizedAt).toBeTruthy();
  });

  test('regular registration rejects an ineligible document type without changing the draft', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await mutateStoredInvoice(inv.id, (invoice) => {
      invoice.documentType = 'non_gst_invoice';
    });

    await expectFinalizationValidationFailure(inv.id, 'regular', {
      documentType: expect.any(String),
    });
  });

  test('unregistered status rejects a tax invoice without changing the draft', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');

    await expectFinalizationValidationFailure(inv.id, 'unregistered', {
      documentType: expect.any(String),
    });
  });

  test('composition status rejects taxable items without changing the draft', async () => {
    const inv = await createInvoice(
      makeFormData({ documentType: 'bill_of_supply' }),
      SUPPLIER,
      CLIENT,
      'regular'
    );

    await expectFinalizationValidationFailure(inv.id, 'composition', {
      itemList: 'Composition levy calculation is not supported for taxable items.',
    });
  });

  test.each([
    ['missing place of supply', (invoice: Record<string, unknown>) => {
      invoice.placeOfSupply = '';
    }],
    ['invalid supplier state', (invoice: Record<string, unknown>) => {
      const supplier = invoice.supplierSnapshot as Record<string, unknown>;
      supplier.stateCode = null;
    }],
  ])('rejects finalization with %s without allocating a number', async (_label, corrupt) => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const raw = await AsyncStorage.getItem('@quoteflow/invoices');
    const invoices = JSON.parse(raw ?? '[]') as Record<string, unknown>[];
    const storedInvoice = invoices.find((invoice) => invoice.id === inv.id);
    if (!storedInvoice) throw new Error('Test invoice not found in storage.');
    corrupt(storedInvoice);
    await AsyncStorage.setItem('@quoteflow/invoices', JSON.stringify(invoices));

    await expect(finalizeInvoice(inv.id, 'regular')).rejects.toBeInstanceOf(
      InvoiceValidationError
    );
    expect(await getSequenceMap()).toEqual({});
    expect(await getInvoiceById(inv.id)).toMatchObject({
      status: 'draft',
      invoiceNumber: null,
    });
  });

  test('sequence increments for each finalization', async () => {
    const a = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const b = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const fa = await finalizeInvoice(a.id, 'regular');
    const fb = await finalizeInvoice(b.id, 'regular');
    // Both have different numbers
    expect(fa.invoiceNumber).not.toBe(fb.invoiceNumber);
    // fb sequence is higher than fa
    const seqA = parseInt(fa.invoiceNumber!.split('-').pop()!, 10);
    const seqB = parseInt(fb.invoiceNumber!.split('-').pop()!, 10);
    expect(seqB).toBe(seqA + 1);
  });

  test('throws InvoiceNotFoundError for unknown id', async () => {
    await expect(finalizeInvoice('nonexistent', 'regular')).rejects.toBeInstanceOf(InvoiceNotFoundError);
  });

  test('throws InvoiceImmutableError if already finalized', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await expect(finalizeInvoice(inv.id, 'regular')).rejects.toBeInstanceOf(InvoiceImmutableError);
  });

  test('finalized invoice is immutable: update rejected', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await expect(
      updateInvoice(inv.id, makeFormData(), SUPPLIER, CLIENT, 'regular')
    ).rejects.toBeInstanceOf(InvoiceImmutableError);
  });

  test('sequence persists in storage', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    const seqMap = await getSequenceMap();
    const values = Object.values(seqMap);
    expect(values.length).toBeGreaterThan(0);
    expect(values[0]).toBe(1);
  });

  test('serializes simultaneous finalizations and preserves both invoices', async () => {
    const first = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const second = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');

    const [finalizedFirst, finalizedSecond] = await Promise.all([
      finalizeInvoice(first.id, 'regular'),
      finalizeInvoice(second.id, 'regular'),
    ]);

    expect(finalizedFirst.invoiceNumber).toMatch(/-0001$/);
    expect(finalizedSecond.invoiceNumber).toMatch(/-0002$/);

    const [storedFirst, storedSecond] = await Promise.all([
      getInvoiceById(first.id),
      getInvoiceById(second.id),
    ]);
    expect(storedFirst).toMatchObject({
      status: 'finalized',
      invoiceNumber: finalizedFirst.invoiceNumber,
    });
    expect(storedSecond).toMatchObject({
      status: 'finalized',
      invoiceNumber: finalizedSecond.invoiceNumber,
    });
  });

  test('failed invoice persistence retires its number without blocking later finalizations', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const originalSetItem = AsyncStorage.setItem;
    Object.defineProperty(AsyncStorage, 'setItem', {
      configurable: true,
      value: async (key: string, value: string) => {
        if (key === '@quoteflow/invoices') {
          throw new Error('Invoice persistence failed.');
        }
        return originalSetItem(key, value);
      },
    });

    try {
      await expect(finalizeInvoice(inv.id, 'regular')).rejects.toThrow(
        'Invoice persistence failed.'
      );
    } finally {
      Object.defineProperty(AsyncStorage, 'setItem', {
        configurable: true,
        value: originalSetItem,
      });
    }

    const draftAfterFailure = await getInvoiceById(inv.id);
    expect(draftAfterFailure).toMatchObject({
      status: 'draft',
      invoiceNumber: null,
      financialYear: null,
    });

    const subsequent = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalizedSubsequent = await finalizeInvoice(subsequent.id, 'regular');
    expect(finalizedSubsequent.invoiceNumber).toMatch(/-0002$/);

    const retry = await finalizeInvoice(inv.id, 'regular');
    expect(retry.invoiceNumber).toMatch(/-0003$/);
  });
});

// ─── Cancelled numbers never reused ──────────────────────────────────────────

describe('invoice number never reused', () => {
  test('cancelled invoice retains its number', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalized = await finalizeInvoice(inv.id, 'regular');
    const numberBefore = finalized.invoiceNumber;
    const cancelled = await cancelInvoice(inv.id);
    expect(cancelled.invoiceNumber).toBe(numberBefore);
  });

  test('next finalized invoice gets a higher sequence than cancelled one', async () => {
    const a = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const fa = await finalizeInvoice(a.id, 'regular');
    await cancelInvoice(a.id); // cancels number 1

    const b = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const fb = await finalizeInvoice(b.id, 'regular'); // must get number 2, not reuse 1

    const seqA = parseInt(fa.invoiceNumber!.split('-').pop()!, 10);
    const seqB = parseInt(fb.invoiceNumber!.split('-').pop()!, 10);
    expect(seqB).toBeGreaterThan(seqA);
    expect(fb.invoiceNumber).not.toBe(fa.invoiceNumber);
  });
});

// ─── cancelInvoice ────────────────────────────────────────────────────────────

describe('cancelInvoice', () => {
  test('cancels a finalized invoice', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    const cancelled = await cancelInvoice(inv.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelledAt).toBeTruthy();
  });

  test('throws InvoiceNotFoundError for unknown id', async () => {
    await expect(cancelInvoice('nonexistent')).rejects.toBeInstanceOf(InvoiceNotFoundError);
  });

  test('throws InvoiceCancelledError if already cancelled', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    await cancelInvoice(inv.id);
    await expect(cancelInvoice(inv.id)).rejects.toBeInstanceOf(InvoiceCancelledError);
  });

  test('throws InvoiceImmutableError for draft (use delete instead)', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await expect(cancelInvoice(inv.id)).rejects.toBeInstanceOf(InvoiceImmutableError);
  });
});

// ─── Sequence corruption guard ────────────────────────────────────────────────

describe('sequence corruption guard', () => {
  test.each([
    ['malformed JSON', 'NOT_VALID_JSON{{{'],
    ['null root', 'null'],
    ['array root', '[]'],
    ['string root', '"sequence"'],
    ['negative counter', '{"2024-25":-5}'],
    ['non-finite counter', '{"2024-25":1e999}'],
    ['non-integer counter', '{"2024-25":1.5}'],
    ['unsafe integer counter', '{"2024-25":9007199254740992}'],
  ])('%s rejects finalization and leaves storage unchanged', async (_label, raw) => {
    await AsyncStorage.setItem('@quoteflow/invoice_sequence', raw);
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');

    await expect(finalizeInvoice(inv.id, 'regular')).rejects.toBeInstanceOf(
      InvoiceSequenceCorruptionError
    );
    expect(await AsyncStorage.getItem('@quoteflow/invoice_sequence')).toBe(raw);
    expect(await getInvoiceById(inv.id)).toMatchObject({
      status: 'draft',
      invoiceNumber: null,
      financialYear: null,
    });
  });

  test('counter at Number.MAX_SAFE_INTEGER cannot overflow', async () => {
    const fy = financialYearForDate(new Date());
    const raw = JSON.stringify({ [fy]: Number.MAX_SAFE_INTEGER });
    await AsyncStorage.setItem('@quoteflow/invoice_sequence', raw);
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');

    await expect(finalizeInvoice(inv.id, 'regular')).rejects.toBeInstanceOf(
      InvoiceSequenceExhaustedError
    );
    expect(await AsyncStorage.getItem('@quoteflow/invoice_sequence')).toBe(raw);
    expect(await getInvoiceById(inv.id)).toMatchObject({
      status: 'draft',
      invoiceNumber: null,
      financialYear: null,
    });
  });

  test('a missing sequence key initializes normally', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');

    const finalized = await finalizeInvoice(inv.id, 'regular');

    expect(finalized.invoiceNumber).toMatch(/-0001$/);
  });
});

// ─── Financial-year transitions ───────────────────────────────────────────────

describe('financial year transitions', () => {
  test('two different financial years have independent sequences', async () => {
    // Simulate: inject sequence map with existing FY
    await AsyncStorage.setItem(
      '@quoteflow/invoice_sequence',
      JSON.stringify({ '2024-25': 10 })
    );

    // Create and finalize in current FY — the counter starts from 1 (or continues current FY)
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const finalized = await finalizeInvoice(inv.id, 'regular');

    const seqMap = await getSequenceMap();
    // The 2024-25 sequence is preserved
    expect(seqMap['2024-25']).toBe(10);
    // The current FY counter was incremented
    const currentFY = financialYearForDate(new Date());
    expect(seqMap[currentFY]).toBeGreaterThanOrEqual(1);
    // Invoice number belongs to current FY
    expect(finalized.invoiceNumber).toContain(currentFY);
  });
});

// ─── convertQuotationToInvoice ────────────────────────────────────────────────

describe('convertQuotationToInvoice', () => {
  test('creates a draft invoice from quotation', async () => {
    const quotation = makeQuotation();
    const inv = await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '27', 'tax_invoice');
    expect(inv.status).toBe('draft');
    expect(inv.sourceQuotationId).toBe('quot-1');
  });

  test('invoice items mirror quotation items', async () => {
    const quotation = makeQuotation();
    const inv = await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '27', 'tax_invoice');
    expect(inv.items.length).toBe(1);
    expect(inv.items[0].description).toBe('UI design');
    expect(inv.items[0].quantity).toBe(2);
    expect(inv.items[0].unitRate).toBe(5000);
  });

  test('default GST rate is 18%', async () => {
    const quotation = makeQuotation();
    const inv = await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '27', 'tax_invoice');
    expect(inv.items[0].gstRatePercent).toBe(18);
  });

  test('original quotation is not modified', async () => {
    const quotation = makeQuotation();
    const originalItems = JSON.stringify(quotation.items);
    await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '27', 'tax_invoice');
    expect(JSON.stringify(quotation.items)).toBe(originalItems);
  });

  test('quotation notes carried over to invoice', async () => {
    const quotation = makeQuotation({ notes: 'From quotation' });
    const inv = await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '27', 'tax_invoice');
    expect(inv.notes).toBe('From quotation');
  });

  test('client snapshot copied from argument', async () => {
    const quotation = makeQuotation();
    const inv = await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '27', 'tax_invoice');
    expect(inv.clientSnapshot?.name).toBe('Test Client');
  });

  test('placeOfSupply set from argument', async () => {
    const quotation = makeQuotation();
    const inv = await convertQuotationToInvoice(quotation, SUPPLIER, CLIENT, 'regular', '29', 'tax_invoice');
    expect(inv.placeOfSupply).toBe('29');
    expect(inv.isInterState).toBe(true); // supplier=27, pos=29
  });
});

// ─── getSequenceMap ───────────────────────────────────────────────────────────

describe('getSequenceMap', () => {
  test('returns empty object when no invoices finalized', async () => {
    const map = await getSequenceMap();
    expect(map).toEqual({});
  });

  test('returns correct map after finalization', async () => {
    const inv = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    await finalizeInvoice(inv.id, 'regular');
    const map = await getSequenceMap();
    const fy = financialYearForDate(new Date());
    expect(map[fy]).toBe(1);
  });
});
