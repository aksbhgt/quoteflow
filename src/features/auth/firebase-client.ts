import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import type { Auth as FirebaseAuthType } from 'firebase/auth';
import { Platform } from 'react-native';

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
const getReactNativePersistence = (
  FirebaseAuth as unknown as {
    getReactNativePersistence: (
      storage: typeof AsyncStorage
    ) => FirebaseAuth.Persistence;
  }
).getReactNativePersistence;

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;

function readFirebaseConfig(): FirebasePublicConfig {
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
  if (Platform.OS === 'web') {
    try {
      firebaseAuth = browserLocalPersistence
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

  try {
    firebaseAuth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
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
