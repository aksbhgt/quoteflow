import AsyncStorage from '@react-native-async-storage/async-storage';

import type { GSTRegistrationStatus } from '../invoices/types';
import type {
  BusinessProfile,
  BusinessProfileFormData,
  BusinessProfileFormErrors,
} from './types';
import {
  normalizeBusinessProfileFormData,
  validateBusinessProfileForm,
} from './validation';
import { stateCodeFromGSTIN } from '../invoices/validation';
import {
  accountStorageKey,
  getAccountStoragePrefix,
} from '../auth/account-storage';

const BUSINESS_PROFILE_KEY = '@quoteflow/business_profile';
const REGISTRATION_STATUSES = new Set<GSTRegistrationStatus>([
  'regular',
  'composition',
  'unregistered',
]);

export class BusinessProfileValidationError extends Error {
  constructor(public readonly fieldErrors: BusinessProfileFormErrors) {
    super('Business profile information is invalid.');
    this.name = 'BusinessProfileValidationError';
  }
}

export class BusinessProfileStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BusinessProfileStorageError';
  }
}

export class BusinessProfileNotFoundError extends Error {
  constructor() {
    super('Business profile not found.');
    this.name = 'BusinessProfileNotFoundError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function profileFromFormData(data: BusinessProfileFormData): BusinessProfile {
  const normalized = normalizeBusinessProfileFormData(data);
  const fieldErrors = validateBusinessProfileForm(normalized);

  if (Object.keys(fieldErrors).length > 0) {
    throw new BusinessProfileValidationError(fieldErrors);
  }

  const registrationStatus = normalized.registrationStatus as GSTRegistrationStatus;
  const gstin = normalized.gstin || null;

  return {
    ownerName: normalized.ownerName,
    businessName: normalized.businessName,
    registrationStatus,
    gstin,
    address: normalized.address,
    stateCode:
      (gstin && stateCodeFromGSTIN(gstin)) || normalized.stateCode,
  };
}

function formDataFromStoredValue(value: unknown): BusinessProfileFormData {
  if (
    !isRecord(value) ||
    typeof value.ownerName !== 'string' ||
    typeof value.businessName !== 'string' ||
    typeof value.registrationStatus !== 'string' ||
    !REGISTRATION_STATUSES.has(
      value.registrationStatus as GSTRegistrationStatus
    ) ||
    (value.gstin !== null && typeof value.gstin !== 'string') ||
    typeof value.address !== 'string' ||
    typeof value.stateCode !== 'string'
  ) {
    throw new BusinessProfileStorageError(
      'Stored business profile has an invalid shape.'
    );
  }

  return {
    ownerName: value.ownerName,
    businessName: value.businessName,
    registrationStatus: value.registrationStatus as GSTRegistrationStatus,
    gstin: value.gstin ?? '',
    address: value.address,
    stateCode: value.stateCode,
  };
}

async function readStoredBusinessProfile(
  storagePrefix: string
): Promise<BusinessProfile | null> {
  const stored = await AsyncStorage.getItem(
    accountStorageKey(storagePrefix, BUSINESS_PROFILE_KEY)
  );
  if (stored === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    throw new BusinessProfileStorageError(
      'Stored business profile contains malformed JSON.'
    );
  }

  const formData = formDataFromStoredValue(parsed);
  try {
    return profileFromFormData(formData);
  } catch (error) {
    if (error instanceof BusinessProfileValidationError) {
      throw new BusinessProfileStorageError(
        'Stored business profile contains invalid data.'
      );
    }
    throw error;
  }
}

export async function getBusinessProfile(): Promise<BusinessProfile | null> {
  const storagePrefix = await getAccountStoragePrefix();
  return readStoredBusinessProfile(storagePrefix);
}

export async function saveBusinessProfile(
  data: BusinessProfileFormData
): Promise<BusinessProfile> {
  const profile = profileFromFormData(data);
  const storagePrefix = await getAccountStoragePrefix();

  // Validate existing storage before allowing an upsert to avoid replacing corruption.
  await readStoredBusinessProfile(storagePrefix);
  await AsyncStorage.setItem(
    accountStorageKey(storagePrefix, BUSINESS_PROFILE_KEY),
    JSON.stringify(profile)
  );

  return profile;
}

export async function cacheBusinessProfile(
  data: BusinessProfileFormData
): Promise<BusinessProfile> {
  const profile = profileFromFormData(data);
  const storagePrefix = await getAccountStoragePrefix();
  await AsyncStorage.setItem(
    accountStorageKey(storagePrefix, BUSINESS_PROFILE_KEY),
    JSON.stringify(profile)
  );
  return profile;
}

export async function updateBusinessProfile(
  data: BusinessProfileFormData
): Promise<BusinessProfile> {
  const storagePrefix = await getAccountStoragePrefix();
  const existing = await readStoredBusinessProfile(storagePrefix);
  if (!existing) throw new BusinessProfileNotFoundError();

  const profile = profileFromFormData(data);
  await AsyncStorage.setItem(
    accountStorageKey(storagePrefix, BUSINESS_PROFILE_KEY),
    JSON.stringify(profile)
  );

  return profile;
}

export async function clearBusinessProfileForAccount(userId: string): Promise<void> {
  if (!userId) return;
  const prefix = `@quoteflow/accounts/${encodeURIComponent(userId)}/`;
  await AsyncStorage.removeItem(accountStorageKey(prefix, BUSINESS_PROFILE_KEY));
}
