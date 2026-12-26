import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Legacy global (un-namespaced) business-data keys. These predate per-account
 * namespacing and have no verified ownership. They are still user business data
 * and must be cleared on logout/account deletion to prevent cross-account
 * exposure on shared devices. They are NOT application preferences.
 *
 * Keep in sync with legacy-data-recovery.ts.
 */
export const LEGACY_BUSINESS_DATA_KEYS = [
  '@quoteflow/business_profile',
  '@quoteflow/clients',
  '@quoteflow/quotations',
  '@quoteflow/quotation_sequence',
  '@quoteflow/invoices',
  '@quoteflow/invoice_sequence',
] as const;

export type LocalDataCleanupReport = {
  clearedKeys: string[];
  errors: string[];
};

function accountPrefix(userId: string): string {
  return `@quoteflow/accounts/${encodeURIComponent(userId)}/`;
}

async function removeKeys(keys: string[]): Promise<LocalDataCleanupReport> {
  const unique = [...new Set(keys)].filter(Boolean);
  if (unique.length === 0) return { clearedKeys: [], errors: [] };

  const clearedKeys: string[] = [];
  const errors: string[] = [];

  // Prefer multiRemove when available; fall back to individual removes so one
  // bad key doesn't prevent others from being cleared.
  try {
    if (typeof AsyncStorage.multiRemove === 'function') {
      await AsyncStorage.multiRemove(unique);
      clearedKeys.push(...unique);
      return { clearedKeys, errors };
    }
  } catch {
    // Fall back to individual deletes below.
  }

  for (const key of unique) {
    try {
      await AsyncStorage.removeItem(key);
      clearedKeys.push(key);
    } catch (error) {
      errors.push(`${key}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { clearedKeys, errors };
}

/**
 * Removes all AsyncStorage keys namespaced to a specific authenticated account.
 * This is the primary defense against account-switching data exposure.
 */
export async function clearAccountScopedBusinessData(
  userId: string
): Promise<LocalDataCleanupReport> {
  if (!userId) return { clearedKeys: [], errors: ['missing userId'] };

  const prefix = accountPrefix(userId);
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const keys = allKeys.filter((key) => key.startsWith(prefix));
    return removeKeys(keys);
  } catch (error) {
    // If we can't enumerate keys, attempt the known profile key directly.
    const fallbackKey = `${prefix}business_profile`;
    try {
      await AsyncStorage.removeItem(fallbackKey);
      return { clearedKeys: [fallbackKey], errors: [] };
    } catch (fallbackError) {
      return {
        clearedKeys: [],
        errors: [
          `enumeration: ${error instanceof Error ? error.message : String(error)}`,
          `fallback: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`,
        ],
      };
    }
  }
}

/**
 * Removes known legacy global (unverified-ownership) business-data keys.
 * Does NOT touch auth/session keys, Firebase persistence, or app preferences.
 */
export async function clearLegacyBusinessData(): Promise<LocalDataCleanupReport> {
  return removeKeys([...LEGACY_BUSINESS_DATA_KEYS]);
}

/**
 * Clears local user-specific cached business data for a signed-in account.
 *
 * Used by logout and confirmed account deletion. Legacy global business data is
 * also cleared because it may contain the same user's business information and
 * would otherwise be exposed across account switches on a shared device.
 *
 * Never clears Firebase auth persistence, SecureStore auth-control keys managed
 * separately, or non-user-specific application preferences.
 */
export async function clearUserLocalBusinessData(
  userId: string
): Promise<LocalDataCleanupReport> {
  const [accountResult, legacyResult] = await Promise.all([
    clearAccountScopedBusinessData(userId),
    clearLegacyBusinessData(),
  ]);

  return {
    clearedKeys: [...accountResult.clearedKeys, ...legacyResult.clearedKeys],
    errors: [...accountResult.errors, ...legacyResult.errors],
  };
}
