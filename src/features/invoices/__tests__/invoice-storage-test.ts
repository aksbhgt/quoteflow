import {
  createInvoice,
  deleteInvoice,
  getInvoices,
  updateInvoice,
  finalizeInvoice,
  cancelInvoice,
} from '../invoice-storage';
import type { InvoiceFormData, SupplierSnapshot } from '../types';
import type { ClientSnapshot } from '../../quotations/types';

const mockApiRequest = jest.fn();
jest.mock('../../auth/api-client', () => {
  const actual = jest.requireActual('../../auth/api-client');
  return { ...actual, authenticatedApiRequest: (...args: unknown[]) => mockApiRequest(...args) };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'req-1' }));

const SUPPLIER: SupplierSnapshot = {
  name: 'Owner',
  businessName: 'Acme',
  gstin: '27AABCU9603R1ZM',
  address: 'Mumbai',
  stateCode: '27',
};

const CLIENT: ClientSnapshot = { name: 'Client', businessName: null, phone: '9999999999', email: null, billingAddress: null, gstin: null };

function makeFormData(overrides: Partial<InvoiceFormData> = {}): InvoiceFormData {
  return {
    documentType: 'tax_invoice',
    clientId: 'client-1',
    placeOfSupply: '27',
    items: [{ description: 'Svc', hsnSac: '9983', quantity: '1', unitRate: '100', discountPercent: '', supplyTreatment: 'taxable', gstRatePercent: '18' }],
    notes: '',
    terms: '',
    ...overrides,
  };
}

const apiInvoice = {
  id: 'inv1',
  invoice_number: null,
  financial_year: null,
  status: 'draft',
  document_type: 'tax_invoice',
  supplier_snapshot: SUPPLIER,
  client_id: 'client-1',
  client_snapshot: CLIENT,
  place_of_supply: '27',
  is_inter_state: false,
  items: [],
  tax_summary: { totalTaxableAmount: 100, totalCgstAmount: 9, totalSgstAmount: 9, totalIgstAmount: 0, totalTaxAmount: 18, grandTotal: 118 },
  notes: null,
  terms: null,
  source_quotation_id: null,
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  finalized_at: null,
  cancelled_at: null,
};

describe('invoice draft remote storage', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('lists invoices', async () => {
    mockApiRequest.mockResolvedValue({ items: [apiInvoice] });
    const items = await getInvoices();
    expect(items[0].id).toBe('inv1');
    expect(items[0].invoiceNumber).toBeNull();
    expect(items[0].status).toBe('draft');
  });

  it('creates a draft invoice', async () => {
    mockApiRequest.mockResolvedValue(apiInvoice);
    const created = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    expect(created.version).toBe(1);
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/invoices', method: 'POST' }));
  });

  it('updates a draft invoice', async () => {
    mockApiRequest
      .mockResolvedValueOnce(apiInvoice) // getInvoiceById
      .mockResolvedValueOnce({ ...apiInvoice, version: 2, notes: 'n' }); // put
    const updated = await updateInvoice('inv1', makeFormData({ notes: 'n' }), SUPPLIER, CLIENT, 'regular');
    expect(updated.version).toBe(2);
    expect(mockApiRequest).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'PUT' }));
  });

  it('deletes a draft invoice', async () => {
    mockApiRequest
      .mockResolvedValueOnce(apiInvoice)
      .mockResolvedValueOnce({ deleted: true, id: 'inv1' });
    await deleteInvoice('inv1');
    expect(mockApiRequest).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'DELETE' }));
  });

  it('deletes a cancelled invoice', async () => {
    mockApiRequest
      .mockResolvedValueOnce({ ...apiInvoice, status: 'cancelled', invoice_number: 'INV-2026-27-0001', version: 3 })
      .mockResolvedValueOnce({ deleted: true, id: 'inv1' });
    await expect(deleteInvoice('inv1')).resolves.toBeUndefined();
    expect(mockApiRequest).toHaveBeenLastCalledWith(expect.objectContaining({
      path: '/api/invoices/inv1?expected_version=3',
      method: 'DELETE',
    }));
  });

  it('refuses deletion for finalized (active) invoices', async () => {
    mockApiRequest.mockResolvedValueOnce({ ...apiInvoice, status: 'finalized', invoice_number: 'INV-2026-27-0001', version: 2 });
    await expect(deleteInvoice('inv1')).rejects.toMatchObject({ name: 'InvoiceImmutableError' });
  });

  it('finalizes a draft invoice with expected_version and idempotency key', async () => {
    mockApiRequest
      .mockResolvedValueOnce(apiInvoice)
      .mockResolvedValueOnce({
        ...apiInvoice,
        status: 'finalized',
        invoice_number: 'INV-2026-27-0001',
        financial_year: '2026-27',
        finalized_at: '2026-04-01T00:00:00.000Z',
        version: 2,
      });
    const finalized = await finalizeInvoice('inv1', 'regular');
    expect(finalized.status).toBe('finalized');
    expect(finalized.invoiceNumber).toBe('INV-2026-27-0001');
    expect(finalized.version).toBe(2);
    expect(mockApiRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({
        path: '/api/invoices/inv1/finalize',
        method: 'POST',
        idempotencyKey: 'req-1',
        body: { expected_version: 1, registration_status: 'regular' },
      })
    );
  });

  it('refuses finalization when invoice is already finalized', async () => {
    mockApiRequest.mockResolvedValueOnce({ ...apiInvoice, status: 'finalized', invoice_number: 'INV-2026-27-0001' });
    await expect(finalizeInvoice('inv1')).rejects.toMatchObject({ name: 'InvoiceImmutableError' });
  });

  it('cancels a finalized invoice and rejects cancelling a draft', async () => {
    mockApiRequest.mockResolvedValueOnce(apiInvoice);
    await expect(cancelInvoice('inv1')).rejects.toMatchObject({ name: 'InvoiceImmutableError' });

    mockApiRequest
      .mockResolvedValueOnce({ ...apiInvoice, status: 'finalized', invoice_number: 'INV-2026-27-0001', version: 2 })
      .mockResolvedValueOnce({ ...apiInvoice, status: 'cancelled', invoice_number: 'INV-2026-27-0001', cancelled_at: '2026-04-02T00:00:00.000Z', version: 3 });
    const cancelled = await cancelInvoice('inv1');
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.invoiceNumber).toBe('INV-2026-27-0001');
  });

  it('sends supplier/client snapshots and computed totals on create', async () => {
    mockApiRequest.mockResolvedValue(apiInvoice);
    await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');
    const call = mockApiRequest.mock.calls[0][0];
    expect(call.body.invoice.supplier_snapshot).toMatchObject({ businessName: 'Acme', stateCode: '27' });
    expect(call.body.invoice.client_snapshot).toMatchObject({ name: 'Client' });
    expect(call.body.invoice.computed_items.length).toBe(1);
    expect(call.body.invoice.tax_summary.grandTotal).toBeGreaterThan(0);
  });

  it('refuses update when existing invoice is not a draft', async () => {
    mockApiRequest.mockResolvedValueOnce({ ...apiInvoice, status: 'finalized' });
    await expect(updateInvoice('inv1', makeFormData(), SUPPLIER, CLIENT, 'regular')).rejects.toMatchObject({ name: 'InvoiceImmutableError' });
  });
});
