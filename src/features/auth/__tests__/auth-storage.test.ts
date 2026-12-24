import * as SecureStore from 'expo-secure-store';

import {
  clearBootstrapRequestId,
  getBootstrapRequestId,
  setBootstrapRequestId,
} from '../auth-storage';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const mockGetItemAsync = SecureStore.getItemAsync as jest.Mock;
const mockSetItemAsync = SecureStore.setItemAsync as jest.Mock;
const mockDeleteItemAsync = SecureStore.deleteItemAsync as jest.Mock;

describe('bootstrap request storage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores and reads a bootstrap request id for the user', async () => {
    mockGetItemAsync.mockResolvedValue('request-123');

    await setBootstrapRequestId('user-1', 'request-123');
    const value = await getBootstrapRequestId('user-1');

    expect(mockSetItemAsync).toHaveBeenCalledWith(
      '@quoteflow/bootstrap-request:user-1',
      'request-123'
    );
    expect(value).toBe('request-123');
  });

  it('clears a stored bootstrap request id', async () => {
    await clearBootstrapRequestId('user-1');
    expect(mockDeleteItemAsync).toHaveBeenCalledWith(
      '@quoteflow/bootstrap-request:user-1'
    );
  });
});
