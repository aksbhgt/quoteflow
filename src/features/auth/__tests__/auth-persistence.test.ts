import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  secureStoreStorage,
  SECURESTORE_KEY_FIREBASE_AUTH,
  locateLegacyAuthSession,
  writeLegacyAuthSessionToSecureStore,
  type LegacySessionMigrationResult,
} from '../auth-persistence';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

const mockGetItemAsync = SecureStore.getItemAsync as jest.Mock;
const mockSetItemAsync = SecureStore.setItemAsync as jest.Mock;
const mockDeleteItemAsync = SecureStore.deleteItemAsync as jest.Mock;
const mockAsyncGetItem = AsyncStorage.getItem as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('secureStoreStorage (Firebase persistence adapter)', () => {
  it('getItem delegates to SecureStore.getItemAsync', async () => {
    mockGetItemAsync.mockResolvedValue('{ "uid": "u1" }');
    const value = await secureStoreStorage.getItem(SECURESTORE_KEY_FIREBASE_AUTH);
    expect(value).toBe('{ "uid": "u1" }');
    expect(mockGetItemAsync).toHaveBeenCalledWith(SECURESTORE_KEY_FIREBASE_AUTH);
  });

  it('getItem returns null when SecureStore has no value', async () => {
    mockGetItemAsync.mockResolvedValue(null);
    const value = await secureStoreStorage.getItem('missing-key');
    expect(value).toBeNull();
  });

  it('setItem delegates to SecureStore.setItemAsync', async () => {
    mockSetItemAsync.mockResolvedValue(undefined);
    await secureStoreStorage.setItem(SECURESTORE_KEY_FIREBASE_AUTH, '{ "uid": "u1" }');
    expect(mockSetItemAsync).toHaveBeenCalledWith(SECURESTORE_KEY_FIREBASE_AUTH, '{ "uid": "u1" }');
  });

  it('removeItem delegates to SecureStore.deleteItemAsync', async () => {
    mockDeleteItemAsync.mockResolvedValue(undefined);
    await secureStoreStorage.removeItem(SECURESTORE_KEY_FIREBASE_AUTH);
    expect(mockDeleteItemAsync).toHaveBeenCalledWith(SECURESTORE_KEY_FIREBASE_AUTH);
  });

  it('throws on SecureStore read failure (no silent fallback)', async () => {
    mockGetItemAsync.mockRejectedValue(new Error('SecureStore unavailable'));
    await expect(secureStoreStorage.getItem(SECURESTORE_KEY_FIREBASE_AUTH)).rejects.toThrow(
      'SecureStore read failed'
    );
  });

  it('throws on SecureStore write failure (no silent fallback to AsyncStorage)', async () => {
    mockSetItemAsync.mockRejectedValue(new Error('quota exceeded'));
    await expect(
      secureStoreStorage.setItem(SECURESTORE_KEY_FIREBASE_AUTH, 'x')
    ).rejects.toThrow('SecureStore write failed');
    // AsyncStorage must not be written to as a fallback.
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('throws on SecureStore delete failure', async () => {
    mockDeleteItemAsync.mockRejectedValue(new Error('delete failed'));
    await expect(secureStoreStorage.removeItem(SECURESTORE_KEY_FIREBASE_AUTH)).rejects.toThrow(
      'SecureStore delete failed'
    );
  });
});

describe('locateLegacyAuthSession', () => {
  it('locates a legacy Firebase auth payload in AsyncStorage', async () => {
    const payload = JSON.stringify({ uid: 'u1', refreshToken: 'rt-1' });
    mockAsyncGetItem.mockResolvedValue(payload);
    const result = (await locateLegacyAuthSession()) as LegacySessionMigrationResult & {
      payload?: string;
    };
    expect(result.reason).toContain('AsyncStorage');
    expect(result.payload).toBe(payload);
    expect(mockAsyncGetItem).toHaveBeenCalled();
  });

  it('reports not-migrated when no payload exists in AsyncStorage', async () => {
    mockAsyncGetItem.mockResolvedValue(null);
    const result = await locateLegacyAuthSession();
    expect(result.migrated).toBe(false);
    expect(result.reason).toContain('no Firebase auth payload');
  });
});

describe('writeLegacyAuthSessionToSecureStore', () => {
  it('writes a valid JSON payload to SecureStore', async () => {
    mockSetItemAsync.mockResolvedValue(undefined);
    const written = await writeLegacyAuthSessionToSecureStore(
      JSON.stringify({ uid: 'u1' })
    );
    expect(written).toBe(true);
    expect(mockSetItemAsync).toHaveBeenCalledWith(
      SECURESTORE_KEY_FIREBASE_AUTH,
      JSON.stringify({ uid: 'u1' })
    );
  });

  it('returns false for invalid JSON without writing', async () => {
    const written = await writeLegacyAuthSessionToSecureStore('not-json');
    expect(written).toBe(false);
    expect(mockSetItemAsync).not.toHaveBeenCalled();
  });

  it('returns false when SecureStore write fails', async () => {
    mockSetItemAsync.mockRejectedValue(new Error('write failed'));
    const written = await writeLegacyAuthSessionToSecureStore(JSON.stringify({ uid: 'u1' }));
    expect(written).toBe(false);
  });
});
