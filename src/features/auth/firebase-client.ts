import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import type { Auth as FirebaseAuthType } from 'firebase/auth';
import { Platform } from 'react-native';

import { secureStoreStorage } from './auth-persistence';

type FirebasePublicConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  messagingSenderId?: string;
  storageBucket?: string;
};

export class FirebaseConfigurationError extends Error {
  constructor() {
    super(
      'Firebase is not configured. Set EXPO_PUBLIC_FIREBASE_API_KEY, EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN, EXPO_PUBLIC_FIREBASE_PROJECT_ID, and EXPO_PUBLIC_FIREBASE_APP_ID.'
    );
    this.name = 'FirebaseConfigurationError';
  }
}

type Auth = FirebaseAuthType;

const { getAuth, initializeAuth } = FirebaseAuth as unknown as {
  getAuth: typeof import('firebase/auth').getAuth;
  initializeAuth: typeof import('firebase/auth').initializeAuth;
};
const { browserLocalPersistence, inMemoryPersistence } = FirebaseAuth as unknown as {
  browserLocalPersistence?: import('firebase/auth').Persistence;
  inMemoryPersistence?: import('firebase/auth').Persistence;
};
const { indexedDBLocalPersistence, getReactNativePersistence } = FirebaseAuth as unknown as {
  indexedDBLocalPersistence?: import('firebase/auth').Persistence;
  getReactNativePersistence: (
    storage: {
      getItem: (key: string) => Promise<string | null>;
      setItem: (key: string, value: string) => Promise<void>;
      removeItem: (key: string) => Promise<void>;
    }
  ) => import('firebase/auth').Persistence;
};

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;

/**
 * Test-only override for the Firebase config returned by readFirebaseConfig.
 * Null in production, so the real environment variables are used. Exposed so
 * tests can drive config without relying on process.env, which jest-expo locks
 * as read-only inside isolated module scopes.
 */
let _firebaseConfigForTesting: FirebasePublicConfig | null = null;

export function setFirebaseConfigForTesting(config: FirebasePublicConfig | null): void {
  _firebaseConfigForTesting = config;
}

/**
 * Test-only override for the platform read by getFirebaseAuth. Null in
 * production, so the real Platform.OS is used. Exposed so tests can drive the
 * native vs. web persistence branch without relying on jest-expo's Platform
 * mocking, which is unreliable in isolated module scopes.
 */
let _platformOSForTesting: string | null = null;

export function setPlatformOSForTesting(os: string | null): void {
  _platformOSForTesting = os;
}

function readFirebaseConfig(): FirebasePublicConfig {
  if (_firebaseConfigForTesting) return _firebaseConfigForTesting;

  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
  const authDomain = process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
  const appId = process.env.EXPO_PUBLIC_FIREBASE_APP_ID;

  if (!apiKey || !authDomain || !projectId || !appId) {
    throw new FirebaseConfigurationError();
  }

  const messagingSenderId = process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID;
  const storageBucket = process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET;

  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    ...(messagingSenderId ? { messagingSenderId } : {}),
    ...(storageBucket ? { storageBucket } : {}),
  };
}

function isAlreadyInitializedError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'auth/already-initialized'
  );
}

export function getFirebaseApp(): FirebaseApp {
  if (firebaseApp) return firebaseApp;

  const config = readFirebaseConfig();
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(config);
  return firebaseApp;
}

export function getFirebaseAuth(): Auth {
  if (firebaseAuth) return firebaseAuth;

  const app = getFirebaseApp();
  const platformOS = _platformOSForTesting ?? Platform.OS;
  if (platformOS === 'web') {
    // Prefer IndexedDB persistence over localStorage on web. IndexedDB is
    // same-origin and is not exposed via document.cookie, but it does NOT
    // prevent token theft through XSS: any JavaScript running on the origin
    // (including an injected XSS payload) can read IndexedDB. Browser-side
    // storage is never a trust boundary; treat the ID token as accessible to
    // same-origin JavaScript.
    // See DEVELOPMENT_STATUS.md and the vault Decisions.md for the full caveat.
    try {
      firebaseAuth = indexedDBLocalPersistence
        ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
        : browserLocalPersistence
          ? initializeAuth(app, { persistence: browserLocalPersistence })
          : initializeAuth(app);
    } catch (error) {
      if (isAlreadyInitializedError(error)) {
        firebaseAuth = getAuth(app);
        return firebaseAuth;
      }

      // Restricted browser storage (private mode / blocked storage) can prevent
      // persistent auth initialization. Fall back gracefully so auth still works.
      try {
        firebaseAuth = inMemoryPersistence
          ? initializeAuth(app, { persistence: inMemoryPersistence })
          : getAuth(app);
      } catch (fallbackError) {
        if (isAlreadyInitializedError(fallbackError)) {
          firebaseAuth = getAuth(app);
          return firebaseAuth;
        }
        firebaseAuth = getAuth(app);
      }
    }
    return firebaseAuth;
  }

  // Native: encrypted SecureStore-backed persistence. AsyncStorage is
  // intentionally NOT used, since it stores data unencrypted at rest.
  try {
    firebaseAuth = initializeAuth(app, {
      persistence: getReactNativePersistence(secureStoreStorage),
    });
  } catch (error) {
    // During reloads Fast Refresh can retain module state; if auth was already
    // initialized for this app, reuse it instead of failing.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'auth/already-initialized'
    ) {
      firebaseAuth = getAuth(app);
      return firebaseAuth;
    }
    throw error;
  }

  return firebaseAuth;
}

/**
 * Initialize Firebase Auth (and its persistence adapter) so that the
 * persistence layer is ready before authentication state is consumed.
 *
 * Safe to call multiple times: after the first initialization it returns the
 * existing Auth instance. Call this at app root before consuming auth state
 * (e.g. before subscribing to onAuthStateChanged) to guarantee the SecureStore
 * / IndexedDB persistence adapter is wired up before any read or write.
 *
 * On native this uses the encrypted SecureStore adapter; on web it uses
 * IndexedDB (with browserLocalPersistence then in-memory fallbacks).
 */
export function initializeAuthPersistence(): Auth {
  return getFirebaseAuth();
}
