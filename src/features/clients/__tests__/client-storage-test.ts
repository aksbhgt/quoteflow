import { createClient, deleteClient, getClientApiErrorMessage, getClients, isClientVersionConflict, updateClient } from '../client-storage';

const mockApiRequest = jest.fn();
jest.mock('../../auth/api-client', () => {
  const actual = jest.requireActual('../../auth/api-client');
  return { ...actual, authenticatedApiRequest: (...args: unknown[]) => mockApiRequest(...args) };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'req-1' }));

const clientPayload = {
  name: 'Acme Co',
  phone: '9876543210',
  businessName: 'Acme',
  email: 'a@b.com',
  gstin: '27AABCU9603R1ZM',
  billingAddress: 'Mumbai',
};

const apiClient = {
  id: 'c1',
  name: 'Acme Co',
  phone: '9876543210',
  business_name: 'Acme',
  email: 'a@b.com',
  gstin: '27AABCU9603R1ZM',
  billing_address: 'Mumbai',
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

describe('client remote storage', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('maps list responses', async () => {
    mockApiRequest.mockResolvedValue({ items: [apiClient] });
    const items = await getClients();
    expect(items[0]).toMatchObject({ id: 'c1', businessName: 'Acme', billingAddress: 'Mumbai', version: 1 });
    expect(mockApiRequest).toHaveBeenCalledWith({ path: '/api/clients', method: 'GET' });
  });

  it('creates client with idempotency and normalized payload', async () => {
    mockApiRequest.mockResolvedValue(apiClient);
    const created = await createClient(clientPayload);
    expect(created.id).toBe('c1');
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({
      path: '/api/clients',
      method: 'POST',
      idempotencyKey: 'req-1',
    }));
  });

  it('updates client with expected version', async () => {
    mockApiRequest.mockResolvedValue({ ...apiClient, version: 2, name: 'Updated' });
    const updated = await updateClient('c1', { ...clientPayload, name: 'Updated' }, 1);
    expect(updated.version).toBe(2);
    expect(mockApiRequest).toHaveBeenCalledWith(expect.objectContaining({
      path: '/api/clients/c1',
      method: 'PUT',
      body: expect.objectContaining({ expected_version: 1 }),
    }));
  });

  it('deletes client with expected version', async () => {
    mockApiRequest.mockResolvedValue({ deleted: true, id: 'c1' });
    await deleteClient('c1', 2);
    expect(mockApiRequest).toHaveBeenCalledWith({
      path: '/api/clients/c1?expected_version=2',
      method: 'DELETE',
      idempotencyKey: 'req-1',
    });
  });

  it('surfaces backend delete failures without reporting success', async () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    mockApiRequest.mockRejectedValue(new ApiRequestError(500, 'Database unavailable.', 'INTERNAL_ERROR'));
    await expect(deleteClient('c1', 2)).rejects.toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Database unavailable.',
    });
    expect(getClientApiErrorMessage(
      new ApiRequestError(401, 'Sign in again.', 'UNAUTHENTICATED'),
      'fallback'
    )).toBe('Sign in again.');
  });

  it('rejects invalid payload locally', async () => {
    await expect(createClient({ ...clientPayload, name: '' })).rejects.toMatchObject({ name: 'ClientValidationError' });
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('maps version conflict helper', () => {
    const { ApiRequestError } = jest.requireActual('../../auth/api-client');
    const err = new ApiRequestError(409, 'stale', 'VERSION_CONFLICT');
    expect(isClientVersionConflict(err)).toBe(true);
    expect(getClientApiErrorMessage(err, 'fallback')).toBe('stale');
  });
});
