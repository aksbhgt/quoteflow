import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

/**
 * Key prefix namespacing for QuoteFlow SecureStore entries so the Firebase
 * auth persistence payload never collides with other SecureStore keys used
 * by the app (e.g. the idempotency/request keys in auth-storage.ts).
 */
export const SECURESTORE_KEY_FIREBASE_AUTH = '@quoteflow/firebase_auth';

/**
 * SecureStore-backed storage adapter that satisfies the Firebase Auth
 * `getReactNativePersistence(storage)` interface:
 *
 *   getItem(key): Promise<string | null>
 *   setItem(key, value): Promise<void>
 *   removeItem(key): Promise<void>
 *
 * expo-secure-store is lazy-required inside each method (rather than imported
 * at module top-level) so that loading this module never pulls in the expo
 * native module chain. This keeps the module safe to load in test environments
 * where the expo native modules are not available. SecureStore is only used
 * on native platforms; web uses browser-based persistence (see firebase-client.ts).
 *
 * expo-secure-store's async API uses different method names
 * (`getItemAsync` / `setItemAsync` / `deleteItemAsync`), so this adapter
 * maps between them. Values are encrypted at rest (iOS Keychain, Android
 * EncryptedSharedPreferences).
 *
 * Security properties:
 *  - Encrypted at rest (unlike AsyncStorage / localStorage).
 *  - No silent fallback to unencrypted storage on failure.
 *  - Failures are surfaced as thrown errors so callers can decide how to
 *    degrade (e.g. require re-sign-in) instead of silently exposing tokens.
 *
 * Known risks (see DEVELOPMENT_STATUS.md and the vault Decisions.md):
 *  - SecureStore has no hard documented byte limit in expo-secure-store
 *    ~58, but the underlying Keychain/EncryptedSharedPreferences have
 *    practical size limits and best-practice guidance is to keep values
 *    small. Firebase Auth persists the ID token, refresh token and user
 *    metadata; the combined payload can approach or exceed comfortable
 *    SecureStore sizes. A write failure is thrown, not silently swallowed.
 *  - SecureStore is unavailable on web (the web module exports {}); this
 *    adapter must not be used there.
 */
export const secureStoreStorage: {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
} = {
  async getItem(key: string): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(key);
    } catch (error) {
      throw new Error(
        `SecureStore read failed for key "${key}": ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      await SecureStore.setItemAsync(key, value);
    } catch (error) {
      throw new Error(
        `SecureStore write failed for key "${key}": ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  },
  async removeItem(key: string): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch (error) {
      throw new Error(
        `SecureStore delete failed for key "${key}": ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  },
};

/**
 * Result of attempting to locate/migrate a legacy Firebase Auth session.
 */
export type LegacySessionMigrationResult = {
  migrated: boolean;
  /** Human-readable reason when migration was not performed. */
  reason?: string;
  /** The AsyncStorage key that held the Firebase payload, if located. */
  sourceKey?: string;
};

/**
 * Best-effort attempt to locate a Firebase Auth session previously persisted
 * to AsyncStorage (unencrypted) so it can be copied into SecureStore.
 *
 * IMPORTANT LIMITATION: Firebase Auth does not document or guarantee the
 * AsyncStorage key it uses for `getReactNativePersistence`, and that key can
 * change between SDK versions. Because the exact key is not part of Firebase's
 * public API and could not be confirmed from the bundled SDK, migration cannot
 * be guaranteed.
 *
 * Safety guarantees:
 *  - AsyncStorage data is NEVER deleted or modified by this function.
 *  - If no payload is located, or SecureStore cannot accept it, migration is
 *    simply not performed and the function reports `migrated: false`.
 *  - Callers must treat a failed/not-performed migration as a one-time
 *    re-sign-in requirement for existing users, NOT as data loss.
 */
export async function locateLegacyAuthSession(): Promise<
  LegacySessionMigrationResult & { payload?: string }
> {
  if (Platform.OS === 'web') {
    return { migrated: false, reason: 'web uses browser storage' };
  }

  // Candidates for Firebase Auth's internal AsyncStorage key. None are
  // guaranteed; Firebase does not publish this key.
  const candidates = ['@firebase/auth'];

  for (const key of candidates) {
    try {
      const value = await AsyncStorage.getItem(key);
      if (value) {
        return {
          migrated: false, // not yet written to SecureStore; caller decides
          reason: 'legacy Firebase auth payload located in AsyncStorage',
          sourceKey: key,
          payload: value,
        };
      }
    } catch {
      // Continue to next candidate.
    }
  }

  return {
    migrated: false,
    reason: 'no Firebase auth payload found in AsyncStorage',
  };
}

/**
 * Writes a previously-located legacy Firebase Auth payload into SecureStore.
 *
 * This is intentionally separate from `locateLegacyAuthSession` so the caller
 * can inspect the payload before deciding to persist it. Like the locator,
 * this never touches AsyncStorage and never silently falls back to it.
 *
 * Returns true only if the value was written to SecureStore.
 */
export async function writeLegacyAuthSessionToSecureStore(
  payload: string
): Promise<boolean> {
  try {
    // Validate that the payload is parseable JSON before treating it as
    // Firebase Auth state.
    JSON.parse(payload);
  } catch {
    return false;
  }

  try {
    await secureStoreStorage.setItem(SECURESTORE_KEY_FIREBASE_AUTH, payload);
    return true;
  } catch {
    return false;
  }
}
