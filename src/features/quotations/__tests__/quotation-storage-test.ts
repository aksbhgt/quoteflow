import {
  QuotationNotFoundError,
  QuotationValidationError,
  createQuotation,
  deleteQuotation,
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
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/quotations', method: 'POST' }));
  });

  it('rejects invalid quotation locally', async () => {
    await expect(createQuotation({ ...formData, items: [] }, null)).rejects.toBeInstanceOf(QuotationValidationError);
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('updates quotation and passes expected version', async () => {
    mockApiRequest.mockResolvedValue({ ...apiQuotation, version: 2 });
    const updated = await updateQuotation('q1', formData, null, 1);
    expect(updated.version).toBe(2);
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({ method: 'PUT', body: expect.objectContaining({ expected_version: 1 }) }));
  });

  it('maps not found to QuotationNotFoundError', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(404, 'not found', 'NOT_FOUND'));
    await expect(getQuotationById('missing')).rejects.toBeInstanceOf(QuotationNotFoundError);
  });

  it('updates status', async () => {
    mockApiRequest.mockResolvedValue({ ...apiQuotation, status: 'sent', version: 2 });
    await updateQuotationStatus('q1', 'sent', 1);
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/quotations/q1/status', method: 'PATCH' }));
  });

  it('deletes quotation', async () => {
    mockApiRequest.mockResolvedValue({ deleted: true, id: 'q1' });
    await deleteQuotation('q1', 1);
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({ method: 'DELETE' }));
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
