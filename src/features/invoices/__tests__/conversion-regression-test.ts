import { authenticatedApiRequest } from '../../auth/api-client';
import type { Quotation } from '../../quotations/types';
import { convertQuotationToInvoice } from '../invoice-storage';
import type { GSTRegistrationStatus } from '../types';

jest.mock('../../auth/api-client', () => ({
  ApiRequestError: class extends Error {},
  authenticatedApiRequest: jest.fn(async () => ({})),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => Math.random().toString(36) }));

const request = authenticatedApiRequest as jest.Mock;

const quotation: Quotation = {
  id: 'q1',
  quotationNumber: 'QTN-2026-0001',
  status: 'sent',
  clientId: null,
  clientSnapshot: null,
  items: [{ id: 'i1', description: 'Work', quantity: 1, unitRate: 1000, discountPercent: 10, total: 900 }],
  notes: null,
  subtotal: 900,
  discountPercent: 5,
  discountAmount: 45,
  grandTotal: 855,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const supplier = { name: 'Owner', businessName: 'Biz', gstin: '27AABCU9603R1ZM', address: 'Addr', stateCode: '27' };

async function convert(status: GSTRegistrationStatus) {
  const gstin = status === 'unregistered' ? null : supplier.gstin;
  await convertQuotationToInvoice(quotation, { ...supplier, gstin }, null, status, '27');
  return request.mock.calls.at(-1)[0].body.invoice;
}

test('conversion keeps the quotation-level discount', async () => {
  const invoice = await convert('regular');
  expect(invoice.tax_summary.taxableTotal).toBe(quotation.grandTotal);
  expect(invoice.items[0].discount_percent).toBe(14.5);
});

test.each([
  ['composition', 'bill_of_supply', 'exempt'],
  ['unregistered', 'non_gst_invoice', 'non_gst'],
] as const)('%s businesses can convert without GST', async (status, documentType, treatment) => {
  const invoice = await convert(status);
  expect(invoice.document_type).toBe(documentType);
  expect(invoice.items[0].supply_treatment).toBe(treatment);
  expect(invoice.tax_summary.totalTax).toBe(0);
});
