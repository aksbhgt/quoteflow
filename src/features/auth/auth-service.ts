import * as Crypto from 'expo-crypto';
import {
  applyActionCode,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';

import { clearUserLocalBusinessData } from './local-data-cleanup';
import type {
  BusinessProfile,
  BusinessProfileFormData,
} from '@/features/business-profile/types';

import { ApiRequestError, authenticatedApiRequest } from './api-client';
import {
  clearBootstrapRequestId,
  clearDeleteAccountRequestId,
  getBootstrapRequestId,
  getDeleteAccountRequestId,
  setBootstrapRequestId,
  setDeleteAccountRequestId,
} from './auth-storage';
import { getFirebaseAuth } from './firebase-client';

export type BootstrapResult = {
  businessProfileId: string;
  existing: boolean;
};

export type RemoteBusinessProfile = {
  id: string;
  owner_name: string;
  business_name: string;
  registration_status: BusinessProfile['registrationStatus'];
  gstin: string | null;
  address: string;
  state_code: string;
  version: number;
};

export function businessProfileFormDataFromRemote(
  profile: RemoteBusinessProfile
): BusinessProfileFormData {
  return {
    ownerName: profile.owner_name,
    businessName: profile.business_name,
    registrationStatus: profile.registration_status,
    gstin: profile.gstin ?? '',
    address: profile.address,
    stateCode: profile.state_code,
  };
}

export function businessProfileFromRemote(
  profile: RemoteBusinessProfile
): BusinessProfile {
  return {
    ownerName: profile.owner_name,
    businessName: profile.business_name,
    registrationStatus: profile.registration_status,
    gstin: profile.gstin,
    address: profile.address,
    stateCode: profile.state_code,
  };
}

export class BusinessProfileVersionConflictError extends Error {
  constructor() {
    super('The business profile was updated by another session.');
    this.name = 'BusinessProfileVersionConflictError';
  }
}

const pendingBusinessProfileUpdates = new Map<
  string,
  { signature: string; requestId: string }
>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firebaseErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

function sanitizedSignInError(error: unknown): Error {
  switch (firebaseErrorCode(error)) {
    case 'auth/invalid-email':
      return new Error('Enter a valid email address.');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return new Error('Incorrect email or password.');
    case 'auth/too-many-requests':
      return new Error('Too many attempts. Please wait and try again.');
    case 'auth/network-request-failed':
      return new Error('Network error. Check your connection and try again.');
    case 'auth/user-disabled':
      return new Error('This account is unavailable. Contact support.');
    default:
      return new Error('Could not sign in. Please try again.');
  }
}

function sanitizedSignUpError(error: unknown): Error {
  switch (firebaseErrorCode(error)) {
    case 'auth/invalid-email':
      return new Error('Enter a valid email address.');
    case 'auth/missing-password':
    case 'auth/weak-password':
      return new Error('Password must be at least 6 characters.');
    case 'auth/email-already-in-use':
      return new Error('An account with this email already exists. Sign in or resend verification.');
    case 'auth/too-many-requests':
      return new Error('Too many attempts. Please wait and try again.');
    case 'auth/network-request-failed':
      return new Error('Network error. Check your connection and try again.');
    case 'auth/operation-not-allowed':
      return new Error('Email/password sign-up is not available right now.');
    default:
      return new Error('Could not create your account. Please try again.');
  }
}

function sanitizedResendError(error: unknown): Error {
  switch (firebaseErrorCode(error)) {
    case 'auth/invalid-email':
      return new Error('Enter a valid email address.');
    case 'auth/missing-password':
      return new Error('Enter your password.');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      // Generic to avoid account-enumeration leakage.
      return new Error('Could not resend verification email. Check your email and password and try again.');
    case 'auth/too-many-requests':
      return new Error('Too many attempts. Please wait and try again.');
    case 'auth/network-request-failed':
      return new Error('Network error. Check your connection and try again.');
    case 'auth/user-disabled':
      return new Error('This account is unavailable. Contact support.');
    default:
      return new Error('Could not resend verification email. Please try again.');
  }
}

function isRemoteBusinessProfile(value: unknown): value is RemoteBusinessProfile {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.owner_name === 'string' &&
    typeof value.business_name === 'string' &&
    (value.registration_status === 'regular' ||
      value.registration_status === 'composition' ||
      value.registration_status === 'unregistered') &&
    (value.gstin === null || typeof value.gstin === 'string') &&
    typeof value.address === 'string' &&
    typeof value.state_code === 'string' &&
    Number.isSafeInteger(value.version)
  );
}

function isBootstrapResult(value: unknown): value is {
  business_profile_id: string;
  business_account_id: string;
  status: string;
  existing?: boolean;
} {
  return (
    isRecord(value) &&
    typeof value.business_profile_id === 'string' &&
    typeof value.business_account_id === 'string' &&
    (value.status === 'active' || value.status === 'existing' || value.status === 'created')
  );
}

function profilePayload(profile: BusinessProfile | BusinessProfileFormData) {
  return {
    owner_name: profile.ownerName,
    business_name: profile.businessName,
    registration_status: profile.registrationStatus,
    gstin: profile.gstin || null,
    address: profile.address,
    state_code: profile.stateCode,
  };
}

async function getOrCreateBootstrapRequestId(userId: string): Promise<string> {
  const existing = await getBootstrapRequestId(userId);
  if (existing) return existing;

  const requestId = Crypto.randomUUID();
  await setBootstrapRequestId(userId, requestId);
  return requestId;
}

export function subscribeToAuthUserChanges(
  callback: (user: User | null) => void
): () => void {
  return onAuthStateChanged(getFirebaseAuth(), callback);
}

export async function restoreSession(): Promise<User | null> {
  const auth = getFirebaseAuth();
  if (auth.currentUser) {
    try {
      await reload(auth.currentUser);
    } catch {
      // If reload fails (offline/token issues), keep the local user and let
      // authenticated API calls surface authorization errors.
    }
    return auth.currentUser;
  }

  return new Promise((resolve) => {
    let unsubscribe: (() => void) = () => undefined;
    unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    });
  });
}

export async function signIn(email: string, password: string): Promise<void> {
  const auth = getFirebaseAuth();
  let credential;
  try {
    credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (error) {
    throw sanitizedSignInError(error);
  }

  try {
    await reload(credential.user);
  } catch {
    // If reload fails, fall back to the credential's known verification state.
  }

  if (!credential.user.emailVerified) {
    await firebaseSignOut(auth);
    throw new Error('Please verify your email before signing in.');
  }
}

export async function signUp(email: string, password: string): Promise<boolean> {
  const auth = getFirebaseAuth();
  let credential;
  try {
    credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  } catch (error) {
    throw sanitizedSignUpError(error);
  }

  try {
    try {
      await sendEmailVerification(credential.user);
    } catch (error) {
      const code = firebaseErrorCode(error);
      if (code === 'auth/too-many-requests') {
        throw new Error('Too many attempts. Please wait and try again before requesting another verification email.');
      }
      if (code === 'auth/network-request-failed') {
        throw new Error('Network error. Your account was created, but the verification email could not be sent. Try resending it.');
      }
      throw new Error('Your account was created, but the verification email could not be sent. Try resending it.');
    }
  } finally {
    await firebaseSignOut(auth);
  }
  return true;
}

export async function resendVerificationEmail(
  email: string,
  password: string
): Promise<'sent' | 'already-verified'> {
  const auth = getFirebaseAuth();
  let credential;
  try {
    credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (error) {
    throw sanitizedResendError(error);
  }

  try {
    try {
      await reload(credential.user);
    } catch {
      // Use the credential state if reload fails.
    }

    if (credential.user.emailVerified) {
      return 'already-verified';
    }

    try {
      await sendEmailVerification(credential.user);
    } catch (error) {
      throw sanitizedResendError(error);
    }
    return 'sent';
  } finally {
    await firebaseSignOut(auth);
  }
}

export async function exchangeEmailConfirmationCode(code: string): Promise<void> {
  await applyActionCode(getFirebaseAuth(), code);
}

export async function signOut(userId: string | null): Promise<void> {
  await firebaseSignOut(getFirebaseAuth());
  if (!userId) return;

  pendingBusinessProfileUpdates.delete(userId);

  // Best-effort local cleanup: attempt every step so one storage failure does
  // not leave other user-specific data behind. The Firebase session is already
  // signed out above (critical step), so local residue is defense-in-depth.
  const errors: string[] = [];
  try {
    await clearBootstrapRequestId(userId);
  } catch {
    errors.push('bootstrap-request-id');
  }
  try {
    await clearDeleteAccountRequestId(userId);
  } catch {
    errors.push('delete-request-id');
  }

  const cleanup = await clearUserLocalBusinessData(userId);
  errors.push(...cleanup.errors);

  if (errors.length > 0) {
    throw new Error('Signed out, but some local account data could not be cleared.');
  }
}

export async function deleteCurrentAccount(userId: string): Promise<void> {
  if (!userId) throw new Error('Sign in before deleting your account.');

  let requestId = await getDeleteAccountRequestId(userId);
  if (!requestId) {
    requestId = Crypto.randomUUID();
    await setDeleteAccountRequestId(userId, requestId);
  }

  const data = await authenticatedApiRequest<unknown>({
    path: '/api/account/delete',
    method: 'POST',
    idempotencyKey: requestId,
    body: { confirm: 'DELETE' },
  });

  const ok =
    isRecord(data) &&
    data.status === 'deleted' &&
    data.account_closed === true &&
    data.firebase_disabled === true &&
    data.refresh_tokens_revoked === true;
  if (!ok) {
    throw new Error('Account deletion returned an invalid response.');
  }

  // Clear local auth-related state after confirmed server-side closure.
  // Best-effort: server-side closure already succeeded, so local cleanup failures
  // must not make a confirmed deletion look failed.
  pendingBusinessProfileUpdates.delete(userId);
  try {
    await clearBootstrapRequestId(userId);
  } catch {
    // best-effort
  }
  try {
    await clearDeleteAccountRequestId(userId);
  } catch {
    // best-effort
  }
  try {
    await clearUserLocalBusinessData(userId);
  } catch {
    // Local cache cleanup is best-effort; server-side closure already succeeded.
  }

  try {
    await firebaseSignOut(getFirebaseAuth());
  } catch {
    // Token revocation may make local sign-out fail; local state is already cleared.
  }
}

export async function getExistingBusinessProfile(): Promise<RemoteBusinessProfile | null> {
  try {
    const data = await authenticatedApiRequest<unknown>({
      path: '/api/business-profile',
      method: 'GET',
    });
    if (data === null) return null;
    if (!isRemoteBusinessProfile(data)) {
      throw new Error('Business profile API returned an invalid response.');
    }
    return data;
  } catch (error) {
    if (error instanceof ApiRequestError) {
      // A new user has no account yet; the API reports that as 403, not 404.
      if (error.status === 404 || error.code === 'ACCOUNT_NOT_FOUND') return null;
    }
    throw error;
  }
}

export async function updateExistingBusinessProfile(
  userId: string,
  expectedVersion: number,
  profile: BusinessProfileFormData
): Promise<RemoteBusinessProfile> {
  if (!userId || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new Error('A signed-in user and valid profile version are required.');
  }

  const payload = profilePayload(profile);
  const signature = JSON.stringify({ expectedVersion, payload });
  const pendingRequest = pendingBusinessProfileUpdates.get(userId);
  const requestId =
    pendingRequest?.signature === signature
      ? pendingRequest.requestId
      : Crypto.randomUUID();
  pendingBusinessProfileUpdates.set(userId, { signature, requestId });

  try {
    const data = await authenticatedApiRequest<unknown>({
      path: '/api/business-profile',
      method: 'PUT',
      idempotencyKey: requestId,
      body: {
        expected_version: expectedVersion,
        profile: payload,
      },
    });
    if (!isRemoteBusinessProfile(data) || data.version !== expectedVersion + 1) {
      throw new Error('Business profile update returned an invalid response.');
    }
    return data;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 409) {
      throw new BusinessProfileVersionConflictError();
    }
    throw error;
  }
}

export async function recoverStoredBootstrap(
  userId: string
): Promise<RemoteBusinessProfile | null> {
  const requestId = await getBootstrapRequestId(userId);
  if (!requestId) return null;
  // Recovery is handled by the bootstrap endpoint's idempotency behavior.
  // If we have a stored request id, ask the server by attempting a no-op-safe
  // lookup through GET; the actual idempotent replay happens on bootstrap call.
  // Keep a direct profile check as the authoritative recovery signal.
  return getExistingBusinessProfile();
}

export async function bootstrapBusinessAccount(
  userId: string,
  profile: BusinessProfile
): Promise<BootstrapResult> {
  const requestId = await getOrCreateBootstrapRequestId(userId);

  try {
    const data = await authenticatedApiRequest<unknown>({
      path: '/api/account/bootstrap',
      method: 'POST',
      idempotencyKey: requestId,
      body: {
        profile: profilePayload(profile),
      },
    });

    if (!isBootstrapResult(data)) {
      throw new Error('Account bootstrap returned an invalid response.');
    }

    return {
      businessProfileId: data.business_profile_id,
      existing: data.existing === true || data.status === 'existing',
    };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 409) {
      // A concurrent or previous bootstrap exists; recover by reading profile.
      const remoteProfile = await getExistingBusinessProfile();
      if (remoteProfile) {
        return { businessProfileId: remoteProfile.id, existing: true };
      }
    }
    throw error;
  }
}
