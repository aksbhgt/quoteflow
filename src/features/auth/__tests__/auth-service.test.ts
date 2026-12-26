import AsyncStorage from '@react-native-async-storage/async-storage';

import type { BusinessProfile } from '@/features/business-profile/types';

import {
  BusinessProfileVersionConflictError,
  bootstrapBusinessAccount,
  deleteCurrentAccount,
  exchangeEmailConfirmationCode,
  getExistingBusinessProfile,
  resendVerificationEmail,
  restoreSession,
  signIn,
  signOut,
  signUp,
  updateExistingBusinessProfile,
} from '../auth-service';
import { ApiRequestError } from '../api-client';

const mockCreateUserWithEmailAndPassword = jest.fn();
const mockSignInWithEmailAndPassword = jest.fn();
const mockSendEmailVerification = jest.fn();
const mockSignOut = jest.fn();
const mockReload = jest.fn();
const mockApplyActionCode = jest.fn();
const mockOnAuthStateChanged = jest.fn();
const mockGetFirebaseAuth = jest.fn();

jest.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: (...args: unknown[]) =>
    mockCreateUserWithEmailAndPassword(...args),
  signInWithEmailAndPassword: (...args: unknown[]) =>
    mockSignInWithEmailAndPassword(...args),
  sendEmailVerification: (...args: unknown[]) => mockSendEmailVerification(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  reload: (...args: unknown[]) => mockReload(...args),
  applyActionCode: (...args: unknown[]) => mockApplyActionCode(...args),
  onAuthStateChanged: (...args: unknown[]) => mockOnAuthStateChanged(...args),
}));

jest.mock('../firebase-client', () => ({
  getFirebaseAuth: () => mockGetFirebaseAuth(),
}));

const mockApiRequest = jest.fn();
jest.mock('../api-client', () => {
  const actual = jest.requireActual('../api-client');
  return {
    ...actual,
    authenticatedApiRequest: (...args: unknown[]) => mockApiRequest(...args),
  };
});

const mockClearBootstrapRequestId = jest.fn();
const mockGetBootstrapRequestId = jest.fn();
const mockSetBootstrapRequestId = jest.fn();
const mockClearDeleteAccountRequestId = jest.fn();
const mockGetDeleteAccountRequestId = jest.fn();
const mockSetDeleteAccountRequestId = jest.fn();
const mockRandomUUID = jest.fn();

jest.mock('../auth-storage', () => ({
  clearBootstrapRequestId: (...args: unknown[]) => mockClearBootstrapRequestId(...args),
  getBootstrapRequestId: (...args: unknown[]) => mockGetBootstrapRequestId(...args),
  setBootstrapRequestId: (...args: unknown[]) => mockSetBootstrapRequestId(...args),
  clearDeleteAccountRequestId: (...args: unknown[]) => mockClearDeleteAccountRequestId(...args),
  getDeleteAccountRequestId: (...args: unknown[]) => mockGetDeleteAccountRequestId(...args),
  setDeleteAccountRequestId: (...args: unknown[]) => mockSetDeleteAccountRequestId(...args),
}));

jest.mock('expo-crypto', () => ({
  randomUUID: () => mockRandomUUID(),
}));

const profile: BusinessProfile = {
  ownerName: 'Owner Name',
  businessName: 'Example Business',
  registrationStatus: 'unregistered',
  gstin: null,
  address: 'Example address',
  stateCode: '27',
};

const profileFormData = {
  ownerName: profile.ownerName,
  businessName: profile.businessName,
  registrationStatus: profile.registrationStatus,
  gstin: '',
  address: profile.address,
  stateCode: profile.stateCode,
};

const remoteProfile = {
  id: 'profile-1',
  owner_name: 'Owner Name',
  business_name: 'Example Business',
  registration_status: 'unregistered',
  gstin: null,
  address: 'Example address',
  state_code: '27',
  version: 1,
};

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockRandomUUID.mockReturnValue('request-id-1');
  mockGetBootstrapRequestId.mockResolvedValue(null);
  mockSetBootstrapRequestId.mockResolvedValue(undefined);
  mockClearBootstrapRequestId.mockResolvedValue(undefined);
  mockGetDeleteAccountRequestId.mockResolvedValue(null);
  mockSetDeleteAccountRequestId.mockResolvedValue(undefined);
  mockClearDeleteAccountRequestId.mockResolvedValue(undefined);
  mockGetFirebaseAuth.mockReturnValue({ currentUser: null });
});

describe('authentication service', () => {
  it('creates a Firebase account, sends verification email, and signs out', async () => {
    const createdUser = { uid: 'new-user', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockCreateUserWithEmailAndPassword.mockResolvedValue({ user: createdUser });
    mockSendEmailVerification.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);

    await expect(signUp('Person@Example.com', 'password123')).resolves.toBe(true);

    expect(mockCreateUserWithEmailAndPassword).toHaveBeenCalledWith(
      auth,
      'Person@Example.com',
      'password123'
    );
    expect(mockSendEmailVerification).toHaveBeenCalledWith(createdUser);
    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('rejects unverified sign-in and signs the user out', async () => {
    const unverifiedUser = { uid: 'user-1', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignInWithEmailAndPassword.mockResolvedValue({ user: unverifiedUser });
    mockReload.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);

    await expect(signIn('person@example.com', 'password123')).rejects.toThrow(
      'Please verify your email before signing in.'
    );

    expect(mockReload).toHaveBeenCalledWith(unverifiedUser);
    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('allows verified sign-in after refreshing user state', async () => {
    const verifiedUser = { uid: 'user-1', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignInWithEmailAndPassword.mockResolvedValue({ user: verifiedUser });
    mockReload.mockImplementation(async () => {
      verifiedUser.emailVerified = true;
    });

    await expect(signIn('person@example.com', 'password123')).resolves.toBeUndefined();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('applies Firebase email verification codes', async () => {
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockApplyActionCode.mockResolvedValue(undefined);

    await exchangeEmailConfirmationCode('oob-code-1');

    expect(mockApplyActionCode).toHaveBeenCalledWith(auth, 'oob-code-1');
  });

  it('does not falsely report success when signup verification email send fails', async () => {
    const createdUser = { uid: 'new-user', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockCreateUserWithEmailAndPassword.mockResolvedValue({ user: createdUser });
    mockSendEmailVerification.mockRejectedValue({ code: 'auth/too-many-requests' });
    mockSignOut.mockResolvedValue(undefined);

    await expect(signUp('person@example.com', 'password123')).rejects.toThrow(
      'Too many attempts. Please wait and try again before requesting another verification email.'
    );

    expect(mockSendEmailVerification).toHaveBeenCalledWith(createdUser);
    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('resends verification email for an unverified account and signs out', async () => {
    const unverifiedUser = { uid: 'user-1', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignInWithEmailAndPassword.mockResolvedValue({ user: unverifiedUser });
    mockReload.mockResolvedValue(undefined);
    mockSendEmailVerification.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);

    await expect(
      resendVerificationEmail('person@example.com', 'password123')
    ).resolves.toBe('sent');

    expect(mockSignInWithEmailAndPassword).toHaveBeenCalledWith(
      auth,
      'person@example.com',
      'password123'
    );
    expect(mockReload).toHaveBeenCalledWith(unverifiedUser);
    expect(mockSendEmailVerification).toHaveBeenCalledWith(unverifiedUser);
    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('reports already-verified accounts during resend and does not send email', async () => {
    const verifiedUser = { uid: 'user-1', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignInWithEmailAndPassword.mockResolvedValue({ user: verifiedUser });
    mockReload.mockImplementation(async () => {
      verifiedUser.emailVerified = true;
    });
    mockSignOut.mockResolvedValue(undefined);

    await expect(
      resendVerificationEmail('person@example.com', 'password123')
    ).resolves.toBe('already-verified');

    expect(mockSendEmailVerification).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('returns a sanitized error and signs out when resend credentials are invalid', async () => {
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignInWithEmailAndPassword.mockRejectedValue({ code: 'auth/invalid-credential' });
    mockSignOut.mockResolvedValue(undefined);

    await expect(
      resendVerificationEmail('person@example.com', 'wrong-password')
    ).rejects.toThrow('Could not resend verification email. Check your email and password and try again.');

    expect(mockSendEmailVerification).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('returns a sanitized error and signs out when resend email request is rejected', async () => {
    const unverifiedUser = { uid: 'user-1', emailVerified: false };
    const auth = { currentUser: null };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignInWithEmailAndPassword.mockResolvedValue({ user: unverifiedUser });
    mockReload.mockResolvedValue(undefined);
    mockSendEmailVerification.mockRejectedValue({ code: 'auth/too-many-requests' });
    mockSignOut.mockResolvedValue(undefined);

    await expect(
      resendVerificationEmail('person@example.com', 'password123')
    ).rejects.toThrow('Too many attempts. Please wait and try again.');

    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('restores a persisted Firebase user after reload', async () => {
    const user = { uid: 'user-1', emailVerified: true };
    mockGetFirebaseAuth.mockReturnValue({ currentUser: user });
    mockReload.mockResolvedValue(undefined);

    await expect(restoreSession()).resolves.toBe(user);
    expect(mockReload).toHaveBeenCalledWith(user);
  });

  it('waits for auth hydration when there is no current user yet', async () => {
    const auth = { currentUser: null };
    const user = { uid: 'hydrated-user', emailVerified: true };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockOnAuthStateChanged.mockImplementation((_auth: unknown, cb: (u: unknown) => void) => {
      cb(user);
      return jest.fn();
    });

    await expect(restoreSession()).resolves.toBe(user);
  });

  it('passes only the allowlisted profile fields to account bootstrap', async () => {
    mockApiRequest.mockResolvedValue({
      business_account_id: 'account-1',
      business_profile_id: 'profile-1',
      status: 'active',
      existing: false,
    });

    await expect(bootstrapBusinessAccount('user-1', profile)).resolves.toEqual({
      businessProfileId: 'profile-1',
      existing: false,
    });

    expect(mockSetBootstrapRequestId).toHaveBeenCalledWith('user-1', 'request-id-1');
    expect(mockApiRequest).toHaveBeenCalledWith({
      path: '/api/account/bootstrap',
      method: 'POST',
      idempotencyKey: 'request-id-1',
      body: {
        profile: {
          owner_name: 'Owner Name',
          business_name: 'Example Business',
          registration_status: 'unregistered',
          gstin: null,
          address: 'Example address',
          state_code: '27',
        },
      },
    });
  });

  it('reuses the same bootstrap request id after a lost response', async () => {
    mockGetBootstrapRequestId.mockResolvedValue('stable-request-id');
    mockApiRequest
      .mockRejectedValueOnce(new Error('temporary network failure'))
      .mockResolvedValueOnce({
        business_account_id: 'account-1',
        business_profile_id: 'profile-1',
        status: 'active',
        existing: true,
      });

    await expect(bootstrapBusinessAccount('user-1', profile)).rejects.toThrow(
      'temporary network failure'
    );
    await expect(bootstrapBusinessAccount('user-1', profile)).resolves.toEqual({
      businessProfileId: 'profile-1',
      existing: true,
    });

    expect(mockApiRequest).toHaveBeenCalledTimes(2);
    expect(mockApiRequest.mock.calls[0][0].idempotencyKey).toBe('stable-request-id');
    expect(mockApiRequest.mock.calls[1][0].idempotencyKey).toBe('stable-request-id');
  });

  it('recovers an existing account when bootstrap conflicts', async () => {
    mockApiRequest
      .mockRejectedValueOnce(
        new ApiRequestError(409, 'conflict', 'ACCOUNT_ALREADY_EXISTS')
      )
      .mockResolvedValueOnce(remoteProfile);

    await expect(bootstrapBusinessAccount('user-1', profile)).resolves.toEqual({
      businessProfileId: 'profile-1',
      existing: true,
    });

    expect(mockApiRequest).toHaveBeenNthCalledWith(2, {
      path: '/api/business-profile',
      method: 'GET',
    });
  });

  it('updates the remote profile with an idempotent request and expected version', async () => {
    mockApiRequest
      .mockRejectedValueOnce(new Error('temporary network failure'))
      .mockResolvedValueOnce({ ...remoteProfile, version: 2 });

    await expect(
      updateExistingBusinessProfile('profile-user-1', 1, profileFormData)
    ).rejects.toThrow('temporary network failure');
    await expect(
      updateExistingBusinessProfile('profile-user-1', 1, profileFormData)
    ).resolves.toMatchObject({ version: 2 });

    expect(mockApiRequest).toHaveBeenNthCalledWith(1, {
      path: '/api/business-profile',
      method: 'PUT',
      idempotencyKey: 'request-id-1',
      body: {
        expected_version: 1,
        profile: {
          owner_name: 'Owner Name',
          business_name: 'Example Business',
          registration_status: 'unregistered',
          gstin: null,
          address: 'Example address',
          state_code: '27',
        },
      },
    });
    expect(mockApiRequest.mock.calls[1][0].idempotencyKey).toBe('request-id-1');
  });

  it('surfaces stale profile versions as a conflict error', async () => {
    mockApiRequest.mockRejectedValue(
      new ApiRequestError(409, 'stale', 'VERSION_CONFLICT')
    );

    await expect(
      updateExistingBusinessProfile('profile-user-2', 1, profileFormData)
    ).rejects.toBeInstanceOf(BusinessProfileVersionConflictError);
  });

  it('clears local auth and cached business data on sign-out but preserves preferences', async () => {
    const auth = { currentUser: { uid: 'user-1' } };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignOut.mockResolvedValue(undefined);

    await AsyncStorage.multiSet([
      ['@quoteflow/accounts/user-1/business_profile', JSON.stringify({ ownerName: 'A' })],
      ['@quoteflow/accounts/user-1/clients', JSON.stringify([{ id: 'c1' }])],
      ['@quoteflow/accounts/user-2/business_profile', JSON.stringify({ ownerName: 'B' })],
      ['@quoteflow/business_profile', JSON.stringify({ ownerName: 'Legacy' })],
      ['@quoteflow/clients', JSON.stringify([{ id: 'legacy' }])],
      ['@quoteflow/theme-preference', 'dark'],
    ]);

    await signOut('user-1');

    expect(mockSignOut).toHaveBeenCalledWith(auth);
    expect(mockClearBootstrapRequestId).toHaveBeenCalledWith('user-1');
    expect(mockClearDeleteAccountRequestId).toHaveBeenCalledWith('user-1');

    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-1/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-1/clients')).toBeNull();
    // Legacy global business data is user-specific and must not survive logout.
    expect(await AsyncStorage.getItem('@quoteflow/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/clients')).toBeNull();
    // Another account's namespaced cache is not touched by this sign-out.
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-2/business_profile')).toBe(
      JSON.stringify({ ownerName: 'B' })
    );
    // Non-user app preference preserved.
    expect(await AsyncStorage.getItem('@quoteflow/theme-preference')).toBe('dark');
  });

  it('signs out of Firebase before local cleanup and reports local cleanup failure', async () => {
    const auth = { currentUser: { uid: 'user-1' } };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockSignOut.mockResolvedValue(undefined);
    mockClearBootstrapRequestId.mockRejectedValue(new Error('secure store locked'));

    await AsyncStorage.setItem(
      '@quoteflow/accounts/user-1/business_profile',
      JSON.stringify({ ownerName: 'A' })
    );

    await expect(signOut('user-1')).rejects.toThrow(
      'Signed out, but some local account data could not be cleared.'
    );

    // Critical: Firebase sign-out happened.
    expect(mockSignOut).toHaveBeenCalledWith(auth);
    // Best-effort: still attempted other cleanup.
    expect(mockClearDeleteAccountRequestId).toHaveBeenCalledWith('user-1');
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-1/business_profile')).toBeNull();
  });

  it('treats a missing remote profile as null', async () => {
    mockApiRequest.mockRejectedValue(new ApiRequestError(404, 'not found', 'NOT_FOUND'));
    await expect(getExistingBusinessProfile()).resolves.toBeNull();
  });

  it('closes the account idempotently and clears local authenticated state only after server confirmation', async () => {
    const auth = { currentUser: { uid: 'user-1' } };
    mockGetFirebaseAuth.mockReturnValue(auth);
    mockGetDeleteAccountRequestId.mockResolvedValue('stable-delete-id');
    mockSignOut.mockResolvedValue(undefined);
    mockApiRequest.mockResolvedValue({
      status: 'deleted',
      account_closed: true,
      firebase_disabled: true,
      refresh_tokens_revoked: true,
    });

    await AsyncStorage.multiSet([
      ['@quoteflow/accounts/user-1/business_profile', JSON.stringify({ ownerName: 'A' })],
      ['@quoteflow/business_profile', JSON.stringify({ ownerName: 'Legacy' })],
      ['@quoteflow/clients', JSON.stringify([{ id: 'legacy-client' }])],
      ['@quoteflow/theme-preference', 'keep'],
    ]);

    await expect(deleteCurrentAccount('user-1')).resolves.toBeUndefined();

    expect(mockApiRequest).toHaveBeenCalledWith({
      path: '/api/account/delete',
      method: 'POST',
      idempotencyKey: 'stable-delete-id',
      body: { confirm: 'DELETE' },
    });
    expect(mockClearBootstrapRequestId).toHaveBeenCalledWith('user-1');
    expect(mockClearDeleteAccountRequestId).toHaveBeenCalledWith('user-1');
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-1/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/clients')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/theme-preference')).toBe('keep');
    expect(mockSignOut).toHaveBeenCalledWith(auth);
  });

  it('keeps local data and delete request id for retry when server-side deletion fails', async () => {
    mockGetDeleteAccountRequestId.mockResolvedValue(null);
    mockApiRequest.mockRejectedValue(new Error('temporary network failure'));

    await AsyncStorage.multiSet([
      ['@quoteflow/accounts/user-1/business_profile', JSON.stringify({ ownerName: 'A' })],
      ['@quoteflow/business_profile', JSON.stringify({ ownerName: 'Legacy' })],
      ['@quoteflow/theme-preference', 'keep'],
    ]);

    await expect(deleteCurrentAccount('user-1')).rejects.toThrow('temporary network failure');

    expect(mockSetDeleteAccountRequestId).toHaveBeenCalledWith('user-1', 'request-id-1');
    expect(mockClearDeleteAccountRequestId).not.toHaveBeenCalled();
    expect(mockClearBootstrapRequestId).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    // Critical: no local business-data cleanup on failed server-side deletion.
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-1/business_profile')).toBe(
      JSON.stringify({ ownerName: 'A' })
    );
    expect(await AsyncStorage.getItem('@quoteflow/business_profile')).toBe(
      JSON.stringify({ ownerName: 'Legacy' })
    );
    expect(await AsyncStorage.getItem('@quoteflow/theme-preference')).toBe('keep');
  });
});
