describe('firebase client', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    delete process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
    delete process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN;
    delete process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
    delete process.env.EXPO_PUBLIC_FIREBASE_APP_ID;
    delete process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID;
    delete process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  const firebaseConfig = {
    apiKey: 'api-key',
    authDomain: 'project.firebaseapp.com',
    projectId: 'project-id',
    appId: 'app-id',
  };

  // expo-secure-store pulls in the expo native module chain, which is not
  // available in the Jest environment. Mock it so requiring firebase-client
  // (which imports the SecureStore adapter) does not load real native modules.
  function mockNativeModules() {
    jest.doMock('../auth-persistence', () => ({
      secureStoreStorage: {
        getItem: jest.fn(),
        setItem: jest.fn(),
        removeItem: jest.fn(),
      },
    }));
    jest.doMock('expo-secure-store', () => ({
      getItemAsync: jest.fn(),
      setItemAsync: jest.fn(),
      deleteItemAsync: jest.fn(),
    }));
  }

  it('throws a clear error when Firebase config is missing', () => {
    jest.isolateModules(() => {
      // No config override: readFirebaseConfig falls back to process.env,
      // which has no EXPO_PUBLIC_* values in this test scope.
      mockNativeModules();
      jest.doMock('firebase/app', () => ({
        getApps: () => [],
        getApp: jest.fn(),
        initializeApp: jest.fn(),
      }));
      jest.doMock('firebase/auth', () => ({
        getAuth: jest.fn(),
        initializeAuth: jest.fn(),
        getReactNativePersistence: jest.fn(),
      }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseApp } = require('../firebase-client');
      expect(() => getFirebaseApp()).toThrow(
        'Firebase is not configured. Set EXPO_PUBLIC_FIREBASE_API_KEY, EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN, EXPO_PUBLIC_FIREBASE_PROJECT_ID, and EXPO_PUBLIC_FIREBASE_APP_ID.'
      );
    });
  });

  it('initializes native auth with SecureStore-backed persistence', () => {
    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'auth' };
      const secureStore = {
        getItem: jest.fn(),
        setItem: jest.fn(),
        removeItem: jest.fn(),
        name: 'secure-store',
      };
      const getReactNativePersistence = jest.fn((storage) => storage);
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest.fn(() => auth);
      const getAuth = jest.fn();

      jest.doMock('firebase/app', () => ({
        getApps: () => [],
        getApp: jest.fn(),
        initializeApp,
      }));
      jest.doMock('firebase/auth', () => ({
        getAuth,
        initializeAuth,
        getReactNativePersistence,
      }));
      jest.doMock('../auth-persistence', () => ({
        secureStoreStorage: secureStore,
      }));
      jest.doMock('expo-secure-store', () => ({
        getItemAsync: jest.fn(),
        setItemAsync: jest.fn(),
        deleteItemAsync: jest.fn(),
      }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const client = require('../firebase-client');
      client.setFirebaseConfigForTesting(firebaseConfig);
      client.setPlatformOSForTesting('ios');
      const { getFirebaseAuth } = client;

      expect(getFirebaseAuth()).toBe(auth);
      expect(getReactNativePersistence).toHaveBeenCalledWith(secureStore);
      expect(initializeApp).toHaveBeenCalledWith(firebaseConfig);
      expect(initializeAuth).toHaveBeenCalledWith(app, { persistence: secureStore });
      expect(getAuth).not.toHaveBeenCalled();
    });
  });

  it('initializes web auth with IndexedDB persistence during initialization', () => {
    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'web-auth' };
      const indexedDBLocalPersistence = { name: 'indexeddb-local' };
      const browserLocalPersistence = { name: 'browser-local' };
      const inMemoryPersistence = { name: 'memory' };
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest.fn(() => auth);
      const getAuth = jest.fn();

      jest.doMock('firebase/app', () => ({
        getApps: () => [],
        getApp: jest.fn(),
        initializeApp,
      }));
      jest.doMock('firebase/auth', () => ({
        getAuth,
        initializeAuth,
        indexedDBLocalPersistence,
        browserLocalPersistence,
        inMemoryPersistence,
      }));
      mockNativeModules();
      jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const client = require('../firebase-client');
      client.setFirebaseConfigForTesting(firebaseConfig);
      client.setPlatformOSForTesting('web');
      const { getFirebaseAuth } = client;

      expect(getFirebaseAuth()).toBe(auth);
      expect(initializeApp).toHaveBeenCalledWith(firebaseConfig);
      expect(initializeAuth).toHaveBeenCalledWith(app, {
        persistence: indexedDBLocalPersistence,
      });
      expect(getAuth).not.toHaveBeenCalled();
    });
  });

  it('reuses existing web auth instance when already initialized', () => {
    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'existing-auth' };
      const indexedDBLocalPersistence = { name: 'indexeddb-local' };
      const browserLocalPersistence = { name: 'browser-local' };
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest.fn(() => {
        throw { code: 'auth/already-initialized' };
      });
      const getAuth = jest.fn(() => auth);

      jest.doMock('firebase/app', () => ({
        getApps: () => [],
        getApp: jest.fn(),
        initializeApp,
      }));
      jest.doMock('firebase/auth', () => ({
        getAuth,
        initializeAuth,
        indexedDBLocalPersistence,
        browserLocalPersistence,
      }));
      mockNativeModules();
      jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const client = require('../firebase-client');
      client.setFirebaseConfigForTesting(firebaseConfig);
      client.setPlatformOSForTesting('web');
      const { getFirebaseAuth } = client;

      expect(getFirebaseAuth()).toBe(auth);
      expect(getAuth).toHaveBeenCalledWith(app);
    });
  });

  it('falls back gracefully when browser persistent storage is unavailable', () => {
    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'memory-auth' };
      const indexedDBLocalPersistence = { name: 'indexeddb-local' };
      const browserLocalPersistence = { name: 'browser-local' };
      const inMemoryPersistence = { name: 'memory' };
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest
        .fn()
        .mockImplementationOnce(() => {
          throw new Error('storage unavailable');
        })
        .mockReturnValueOnce(auth);
      const getAuth = jest.fn();

      jest.doMock('firebase/app', () => ({
        getApps: () => [],
        getApp: jest.fn(),
        initializeApp,
      }));
      jest.doMock('firebase/auth', () => ({
        getAuth,
        initializeAuth,
        indexedDBLocalPersistence,
        browserLocalPersistence,
        inMemoryPersistence,
      }));
      mockNativeModules();
      jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const client = require('../firebase-client');
      client.setFirebaseConfigForTesting(firebaseConfig);
      client.setPlatformOSForTesting('web');
      const { getFirebaseAuth } = client;

      expect(getFirebaseAuth()).toBe(auth);
      expect(initializeAuth).toHaveBeenNthCalledWith(1, app, {
        persistence: indexedDBLocalPersistence,
      });
      expect(initializeAuth).toHaveBeenNthCalledWith(2, app, {
        persistence: inMemoryPersistence,
      });
      expect(getAuth).not.toHaveBeenCalled();
    });
  });

  it('reuses existing native auth instance when already initialized', () => {
    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'existing-native-auth' };
      const secureStore = {
        getItem: jest.fn(),
        setItem: jest.fn(),
        removeItem: jest.fn(),
        name: 'secure-store',
      };
      const getReactNativePersistence = jest.fn((storage) => storage);
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest.fn(() => {
        throw { code: 'auth/already-initialized' };
      });
      const getAuth = jest.fn(() => auth);

      jest.doMock('firebase/app', () => ({
        getApps: () => [],
        getApp: jest.fn(),
        initializeApp,
      }));
      jest.doMock('firebase/auth', () => ({
        getAuth,
        initializeAuth,
        getReactNativePersistence,
      }));
      jest.doMock('../auth-persistence', () => ({
        secureStoreStorage: secureStore,
      }));
      jest.doMock('expo-secure-store', () => ({
        getItemAsync: jest.fn(),
        setItemAsync: jest.fn(),
        deleteItemAsync: jest.fn(),
      }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const client = require('../firebase-client');
      client.setFirebaseConfigForTesting(firebaseConfig);
      client.setPlatformOSForTesting('ios');
      const { getFirebaseAuth } = client;

      expect(getFirebaseAuth()).toBe(auth);
      expect(getReactNativePersistence).toHaveBeenCalledWith(secureStore);
      expect(getAuth).toHaveBeenCalledWith(app);
    });
  });
});
