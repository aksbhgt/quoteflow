import {
  AccountStorageAccessError,
  getAccountStoragePrefix,
} from '../account-storage';

const mockGetFirebaseAuth = jest.fn();

jest.mock('../firebase-client', () => ({
  getFirebaseAuth: () => mockGetFirebaseAuth(),
}));

describe('account-scoped local storage identity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the authenticated Firebase user', async () => {
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'restored-user', emailVerified: true },
    });

    await expect(getAccountStoragePrefix()).resolves.toBe(
      '@quoteflow/accounts/restored-user/'
    );
  });

  it('rejects local business-data access after sign-out', async () => {
    mockGetFirebaseAuth.mockReturnValue({ currentUser: null });

    await expect(getAccountStoragePrefix()).rejects.toBeInstanceOf(
      AccountStorageAccessError
    );
  });

  it('rejects access when the signed-in user is not verified', async () => {
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'unverified-user', emailVerified: false },
    });

    await expect(getAccountStoragePrefix()).rejects.toBeInstanceOf(
      AccountStorageAccessError
    );
  });

  it('does not trust caller-provided identity and encodes the Firebase uid', async () => {
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'account/a', emailVerified: true },
    });

    await expect(getAccountStoragePrefix()).resolves.toBe(
      '@quoteflow/accounts/account%2Fa/'
    );
  });
});
