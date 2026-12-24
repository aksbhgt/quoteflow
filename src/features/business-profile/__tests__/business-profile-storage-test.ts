import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  BusinessProfileNotFoundError,
  BusinessProfileStorageError,
  cacheBusinessProfile,
  getBusinessProfile,
  saveBusinessProfile,
  updateBusinessProfile,
} from '../business-profile-storage';
import type { BusinessProfileFormData } from '../types';

const mockGetFirebaseAuth = jest.fn();

jest.mock('../../auth/firebase-client', () => ({
  getFirebaseAuth: () => mockGetFirebaseAuth(),
}));

const STORAGE_KEY =
  '@quoteflow/accounts/test-user/business_profile';
const LEGACY_STORAGE_KEY = '@quoteflow/business_profile';

function setAuthenticatedUser(uid: string): void {
  mockGetFirebaseAuth.mockReturnValue({
    currentUser: { uid, emailVerified: true },
  });
}

function makeFormData(
  overrides: Partial<BusinessProfileFormData> = {}
): BusinessProfileFormData {
  return {
    ownerName: 'Amit Kumar',
    businessName: 'AK Design Studio',
    registrationStatus: 'regular',
    gstin: '27AABCU9603R1ZM',
    address: '123 Main Street, Mumbai',
    stateCode: '',
    ...overrides,
  };
}

beforeEach(async () => {
  setAuthenticatedUser('test-user');
  await AsyncStorage.clear();
});

describe('business profile storage', () => {
  test('creates and retrieves the profile', async () => {
    const saved = await saveBusinessProfile(makeFormData());

    await expect(getBusinessProfile()).resolves.toEqual(saved);
    expect(saved.stateCode).toBe('27');
    expect(saved.gstin).toBe('27AABCU9603R1ZM');
  });

  test('normalizes inputs before saving', async () => {
    const saved = await saveBusinessProfile(
      makeFormData({
        ownerName: '  Amit Kumar ',
        businessName: ' AK Design Studio ',
        gstin: ' 27aabcu9603r1zm ',
        address: ' 123 Main Street, Mumbai ',
        stateCode: ' 27 ',
      })
    );

    expect(saved).toMatchObject({
      ownerName: 'Amit Kumar',
      businessName: 'AK Design Studio',
      gstin: '27AABCU9603R1ZM',
      address: '123 Main Street, Mumbai',
      stateCode: '27',
    });
  });

  test('updates an existing profile', async () => {
    await saveBusinessProfile(makeFormData());

    const updated = await updateBusinessProfile(
      makeFormData({
        ownerName: 'Priya Sharma',
        businessName: 'PS Consulting',
        registrationStatus: 'unregistered',
        gstin: '',
        address: '456 Park Road, Delhi',
        stateCode: '07',
      })
    );

    expect(updated).toMatchObject({
      ownerName: 'Priya Sharma',
      businessName: 'PS Consulting',
      registrationStatus: 'unregistered',
      gstin: null,
      stateCode: '07',
    });
    await expect(getBusinessProfile()).resolves.toEqual(updated);
  });

  test('synchronizes an authoritative remote profile into the local cache', async () => {
    await saveBusinessProfile(makeFormData());

    const cached = await cacheBusinessProfile(
      makeFormData({
        ownerName: 'Remote Owner',
        businessName: 'Remote Business',
        registrationStatus: 'unregistered',
        gstin: '',
        address: '456 Park Road, Delhi',
        stateCode: '07',
      })
    );

    expect(cached).toMatchObject({
      ownerName: 'Remote Owner',
      businessName: 'Remote Business',
      registrationStatus: 'unregistered',
      gstin: null,
      stateCode: '07',
    });
    await expect(getBusinessProfile()).resolves.toEqual(cached);
  });

  test('returns null when the profile key is missing', async () => {
    await expect(getBusinessProfile()).resolves.toBeNull();
  });

  test('does not adopt unscoped legacy profiles for the authenticated account', async () => {
    const legacy = JSON.stringify({
      ownerName: 'Legacy Owner',
      businessName: 'Legacy Business',
      registrationStatus: 'unregistered',
      gstin: null,
      address: 'Legacy address',
      stateCode: '27',
    });
    await AsyncStorage.setItem(LEGACY_STORAGE_KEY, legacy);

    await expect(getBusinessProfile()).resolves.toBeNull();
    expect(await AsyncStorage.getItem(LEGACY_STORAGE_KEY)).toBe(legacy);
    expect(await AsyncStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  test('keeps cached profiles separate when authenticated accounts switch', async () => {
    const profileA = await saveBusinessProfile(makeFormData());

    setAuthenticatedUser('account-b');
    await expect(getBusinessProfile()).resolves.toBeNull();
    const profileB = await saveBusinessProfile(
      makeFormData({ businessName: 'Account B Business' })
    );

    setAuthenticatedUser('test-user');
    await expect(getBusinessProfile()).resolves.toEqual(profileA);
    setAuthenticatedUser('account-b');
    await expect(getBusinessProfile()).resolves.toEqual(profileB);
  });

  test('does not update when no profile exists', async () => {
    await expect(
      updateBusinessProfile(makeFormData())
    ).rejects.toBeInstanceOf(BusinessProfileNotFoundError);
  });

  test('rejects invalid input with field-specific errors', async () => {
    await expect(
      saveBusinessProfile(
        makeFormData({ ownerName: '', address: '', gstin: 'invalid' })
      )
    ).rejects.toMatchObject({
      name: 'BusinessProfileValidationError',
      fieldErrors: {
        ownerName: expect.any(String),
        address: expect.any(String),
        gstin: expect.any(String),
      },
    });
  });

  test('rejects malformed stored JSON without overwriting it', async () => {
    const corrupted = '{not json';
    await AsyncStorage.setItem(STORAGE_KEY, corrupted);

    await expect(getBusinessProfile()).rejects.toBeInstanceOf(
      BusinessProfileStorageError
    );
    await expect(saveBusinessProfile(makeFormData())).rejects.toBeInstanceOf(
      BusinessProfileStorageError
    );
    expect(await AsyncStorage.getItem(STORAGE_KEY)).toBe(corrupted);
  });

  test('rejects invalid stored profile data without overwriting it', async () => {
    const corrupted = JSON.stringify({
      ownerName: '',
      businessName: 'AK Design Studio',
      registrationStatus: 'regular',
      gstin: '27AABCU9603R1ZM',
      address: '123 Main Street',
      stateCode: '27',
    });
    await AsyncStorage.setItem(STORAGE_KEY, corrupted);

    await expect(getBusinessProfile()).rejects.toBeInstanceOf(
      BusinessProfileStorageError
    );
    await expect(saveBusinessProfile(makeFormData())).rejects.toBeInstanceOf(
      BusinessProfileStorageError
    );
    expect(await AsyncStorage.getItem(STORAGE_KEY)).toBe(corrupted);
  });

  test('surfaces storage read failures', async () => {
    const originalGetItem = AsyncStorage.getItem;
    Object.defineProperty(AsyncStorage, 'getItem', {
      configurable: true,
      value: async () => {
        throw new Error('Profile read failed.');
      },
    });

    try {
      await expect(getBusinessProfile()).rejects.toThrow('Profile read failed.');
    } finally {
      Object.defineProperty(AsyncStorage, 'getItem', {
        configurable: true,
        value: originalGetItem,
      });
    }
  });

  test('surfaces storage write failures without claiming the profile was saved', async () => {
    const originalSetItem = AsyncStorage.setItem;
    Object.defineProperty(AsyncStorage, 'setItem', {
      configurable: true,
      value: async () => {
        throw new Error('Profile write failed.');
      },
    });

    try {
      await expect(saveBusinessProfile(makeFormData())).rejects.toThrow(
        'Profile write failed.'
      );
    } finally {
      Object.defineProperty(AsyncStorage, 'setItem', {
        configurable: true,
        value: originalSetItem,
      });
    }

    expect(await AsyncStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
