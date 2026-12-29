import { authenticatedApiRequest } from '../../auth/api-client';
import { cancelInvoice } from '../../invoices/invoice-storage';
import { createQuotation, QuotationFinalizeError } from '../quotation-storage';

jest.mock('../../auth/api-client', () => ({
  ApiRequestError: class extends Error {},
  authenticatedApiRequest: jest.fn(),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));

const request = authenticatedApiRequest as jest.Mock;

beforeEach(() => request.mockReset());

test('a failed finalize reports the draft that was already saved', async () => {
  request.mockImplementation(async ({ method, path }) => {
    if (method === 'POST' && path === '/api/quotations') {
      return { id: 'q1', quotation_number: 'QTN-2026-0001', status: 'draft', items: [], version: 1 };
    }
    throw new Error('offline');
  });
  const data = {
    clientId: '',
    items: [{ description: 'Work', quantity: '1', unitRate: '10', discountPercent: '' }],
    notes: '',
    discountPercent: '',
  };
  const error = await createQuotation(data, null, { finalize: true }).catch((e) => e);
  expect(error).toBeInstanceOf(QuotationFinalizeError);
  expect(error.saved.id).toBe('q1');
});

test('cancelling sends the version the user was looking at', async () => {
  request.mockResolvedValue({ id: 'i1', version: 7, items: [], status: 'finalized' });
  await cancelInvoice('i1', 3);
  const post = request.mock.calls.find(([call]) => call.method === 'POST');
  expect(post?.[0].body).toEqual({ expected_version: 3 });
});
