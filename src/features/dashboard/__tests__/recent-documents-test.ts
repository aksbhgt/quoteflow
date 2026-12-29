import { buildRecentDocuments, formatRecentDocumentDate, getRecentDocumentsErrorMessage } from '../recent-documents';
import type { Quotation } from '../../quotations/types';
import type { Invoice } from '../../invoices/types';

const quotation = (overrides: Partial<Quotation> = {}): Quotation => ({
  id: 'q1',
  quotationNumber: 'QTN-2026-0001',
  status: 'draft',
  clientId: null,
  clientSnapshot: { name: 'Acme', businessName: 'Acme Co', phone: '1', email: null, billingAddress: null, gstin: null },
  items: [],
  notes: null,
  subtotal: 100,
  discountPercent: 0,
  discountAmount: 0,
  grandTotal: 100,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const invoice = (overrides: Partial<Invoice> = {}): Invoice =>
  ({
    id: 'i1',
    invoiceNumber: 'INV-2026-27-0001',
    financialYear: '2026-27',
    status: 'finalized',
    documentType: 'tax_invoice',
    supplierSnapshot: { name: 'Biz', businessName: null, gstin: null, address: null, stateCode: '27' },
    clientId: null,
    clientSnapshot: { name: 'Client', businessName: null, phone: '1', email: null, billingAddress: null, gstin: null },
    placeOfSupply: '27',
    isInterState: false,
    items: [],
    taxSummary: { taxableTotal: 100, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalTax: 0, grandTotal: 118 },
    notes: null,
    terms: null,
    sourceQuotationId: null,
    version: 2,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    finalizedAt: '2026-01-02T00:00:00.000Z',
    cancelledAt: null,
    ...overrides,
  }) as Invoice;

describe('recent documents', () => {
  test('includes draft and finalized quotations/invoices and sorts by recent activity', () => {
    const items = buildRecentDocuments(
      [
        quotation({ id: 'q-draft', status: 'draft', updatedAt: '2026-01-03T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }),
        quotation({ id: 'q-sent', status: 'sent', quotationNumber: 'QTN-2026-0002', updatedAt: '2026-01-05T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }),
      ],
      [
        invoice({ id: 'i-draft', status: 'draft', invoiceNumber: null, updatedAt: '2026-01-04T00:00:00.000Z', createdAt: '2026-01-04T00:00:00.000Z' }),
        invoice({ id: 'i-final', status: 'finalized', updatedAt: '2026-01-02T00:00:00.000Z', createdAt: '2026-01-02T00:00:00.000Z' }),
      ],
      10
    );

    expect(items.map((item) => item.id)).toEqual(['q-sent', 'i-draft', 'q-draft', 'i-final']);
    expect(items.find((item) => item.id === 'q-sent')).toMatchObject({
      kind: 'quotation',
      tab: 'quotations',
      documentTypeLabel: 'Quotation',
      statusLabel: 'Sent',
      customerName: 'Acme Co',
      total: 100,
    });
    expect(items.find((item) => item.id === 'i-draft')).toMatchObject({
      kind: 'invoice',
      tab: 'invoices',
      kindLabel: 'Invoice',
      documentNumber: 'Draft',
      statusLabel: 'Draft',
    });
  });

  test('limits results and uses most recently updated record', () => {
    const items = buildRecentDocuments([quotation({ id: 'q1' }), quotation({ id: 'q2', updatedAt: '2026-02-01T00:00:00.000Z' })], [], 1);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('q2');
  });

  test('formats dates and error messages safely', () => {
    expect(formatRecentDocumentDate('2026-01-05T00:00:00.000Z')).toContain('Jan');
    expect(formatRecentDocumentDate('not-a-date')).toBe('not-a-date');
    expect(getRecentDocumentsErrorMessage(new Error('boom'))).toBe('boom');
    expect(getRecentDocumentsErrorMessage(null)).toMatch(/Could not load recent documents/);
  });
});
