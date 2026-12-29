import {
  QuotationNotFoundError,
  QuotationValidationError,
  createQuotation,
  deleteQuotation,
  finalizeQuotation,
  getQuotationById,
  getQuotations,
  updateQuotation,
  updateQuotationStatus,
} from '../quotation-storage';
import type { QuotationFormData } from '../types';

const mockApiRequest = jest.fn();
jest.mock('../../auth/api-client', () => {
  const actual = jest.requireActual('../../auth/api-client');
  return { ...actual, authenticatedApiRequest: (...args: unknown[]) => mockApiRequest(...args) };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'req-1' }));

const formData: QuotationFormData = {
  clientId: '',
  items: [{ description: 'Design', quantity: '2', unitRate: '100', discountPercent: '0' }],
  notes: 'Thanks',
  discountPercent: '0',
};

const apiQuotation = {
  id: 'q1',
  quotation_number: 'QTN-2026-0001',
  status: 'draft',
  client_id: null,
  client_snapshot: null,
  items: [{ id: 'i1', description: 'Design', quantity: 2, unit_rate: 100, discount_percent: 0, total: 200 }],
  notes: 'Thanks',
  subtotal: 200,
  discount_percent: 0,
  discount_amount: 0,
  grand_total: 200,
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

describe('quotation remote storage', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('lists quotations', async () => {
    mockApiRequest.mockResolvedValue({ items: [apiQuotation] });
    const items = await getQuotations();
    expect(items[0].quotationNumber).toBe('QTN-2026-0001');
    expect(items[0].version).toBe(1);
  });

  it('creates quotation with validated payload', async () => {
    mockApiRequest.mockResolvedValue(apiQuotation);
    const created = await createQuotation(formData, null);
    expect(created.id).toBe('q1');
    expect(mockApiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/api/quotations',
        method: 'POST',
        body: { quotation: expect.any(Object) },
      })
    );
  });

  it('creates and then marks a quotation as sent when finalize is requested', async () => {
    mockApiRequest
      .mockResolvedValueOnce({ ...apiQuotation, status: 'draft', version: 1 })
      .mockResolvedValueOnce({ ...apiQuotation, status: 'sent', version: 2 });
    const created = await createQuotation(formData, null, { finalize: true });
    expect(created.status).toBe('sent');
    expect(mockApiRequest).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ path: '/api/quotations', method: 'POST' })
    );
    expect(mockApiRequest).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        path: '/api/quotations/q1/status',
        method: 'PATCH',
        body: { expected_version: 1, status: 'sent' },
      })
    );
  });

  it('rejects invalid quotation locally', async () => {
    await expect(createQuotation({ ...formData, items: [] }, null)).rejects.toBeInstanceOf(QuotationValidationError);
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('updates quotation and passes expected version', async () => {
    mockApiRequest.mockResolvedValue({ ...apiQuotation, version: 2 });
    const updated = await updateQuotation('q1', formData, null, 1);
    expect(updated.version).toBe(2);
    expect(mockApiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'PUT',
        body: expect.objectContaining({ expected_version: 1, quotation: expect.any(Object) }),
      })
    );
  });

  it('updates a draft and then marks it as sent when finalize is requested', async () => {
    mockApiRequest
      .mockResolvedValueOnce({ ...apiQuotation, status: 'draft', version: 2 })
      .mockResolvedValueOnce({ ...apiQuotation, status: 'sent', version: 3 });
    const updated = await updateQuotation('q1', formData, null, 1, { finalize: true });
    expect(updated.status).toBe('sent');
    expect(mockApiRequest).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ method: 'PUT', body: expect.objectContaining({ expected_version: 1 }) })
    );
    expect(mockApiRequest).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        path: '/api/quotations/q1/status',
        method: 'PATCH',
        body: { expected_version: 2, status: 'sent' },
      })
    );
  });

  it('retains historical customer snapshot after the client is deleted', async () => {
    mockApiRequest.mockResolvedValue({
      items: [
        {
          ...apiQuotation,
          client_id: null,
          client_snapshot: {
            name: 'Acme Co',
            business_name: 'Acme',
            phone: '9876543210',
            email: 'a@b.com',
            billing_address: 'Mumbai',
            gstin: '27AABCU9603R1ZM',
          },
        },
      ],
    });
    const items = await getQuotations();
    expect(items[0].clientId).toBeNull();
    expect(items[0].clientSnapshot).toEqual({
      name: 'Acme Co',
      businessName: 'Acme',
      phone: '9876543210',
      email: 'a@b.com',
      billingAddress: 'Mumbai',
      gstin: '27AABCU9603R1ZM',
    });
  });

  it('maps deletion not-found to QuotationNotFoundError', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(404, 'not found', 'NOT_FOUND'));
    await expect(deleteQuotation('missing', 1)).rejects.toBeInstanceOf(
      QuotationNotFoundError
    );
  });

  it('maps not found to QuotationNotFoundError', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(404, 'not found', 'NOT_FOUND'));
    await expect(getQuotationById('missing')).rejects.toBeInstanceOf(QuotationNotFoundError);
  });

  it('updates status', async () => {
    mockApiRequest.mockResolvedValue({ ...apiQuotation, status: 'sent', version: 2 });
    const updated = await updateQuotationStatus('q1', 'sent', 1);
    expect(updated.status).toBe('sent');
    expect(mockApiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/api/quotations/q1/status',
        method: 'PATCH',
        body: { expected_version: 1, status: 'sent' },
      })
    );
  });

  it('finalizes a quotation through the status endpoint (sent transition)', async () => {
    mockApiRequest.mockResolvedValue({ ...apiQuotation, status: 'sent', version: 2 });
    const finalized = await finalizeQuotation('q1', 1);
    expect(finalized.status).toBe('sent');
    expect(mockApiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/api/quotations/q1/status',
        method: 'PATCH',
        body: { expected_version: 1, status: 'sent' },
      })
    );
  });

  it('deletes quotation with expected version', async () => {
    mockApiRequest.mockResolvedValue({ deleted: true, id: 'q1' });
    await deleteQuotation('q1', 1);
    expect(mockApiRequest).toHaveBeenCalledWith({
      path: '/api/quotations/q1?expected_version=1',
      method: 'DELETE',
      idempotencyKey: 'req-1',
    });
  });

  it('surfaces backend deletion failures without reporting success', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(500, 'Database unavailable.', 'INTERNAL_ERROR'));
    await expect(deleteQuotation('q1', 1)).rejects.toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Database unavailable.',
    });
    mockApiRequest.mockRejectedValue(new ApiRequestError(401, 'Sign in again.', 'UNAUTHENTICATED'));
    await expect(deleteQuotation('q1', 1)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('maps immutable conflict to QuotationImmutableError', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(409, 'immutable', 'IMMUTABLE_QUOTATION'));
    await expect(updateQuotation('q1', formData, null, 1)).rejects.toMatchObject({ name: 'QuotationImmutableError' });
  });

  it('surfaces version conflict ApiRequestError', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(409, 'stale', 'VERSION_CONFLICT'));
    await expect(deleteQuotation('q1', 1)).rejects.toBeInstanceOf(ApiRequestError);
  });
});
