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

  it('throws a clear error when Firebase config is missing', () => {
    jest.isolateModules(() => {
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
      jest.doMock('@react-native-async-storage/async-storage', () => ({}));
      jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseApp } = require('../firebase-client');
      expect(() => getFirebaseApp()).toThrow(
        'Firebase is not configured. Set EXPO_PUBLIC_FIREBASE_API_KEY, EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN, EXPO_PUBLIC_FIREBASE_PROJECT_ID, and EXPO_PUBLIC_FIREBASE_APP_ID.'
      );
    });
  });

  it('initializes native auth with React Native persistence', () => {
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'api-key';
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'project.firebaseapp.com';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'project-id';
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'app-id';

    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'auth' };
      const persistence = { name: 'persistence' };
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest.fn(() => auth);
      const getReactNativePersistence = jest.fn(() => persistence);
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
      jest.doMock('@react-native-async-storage/async-storage', () => ({ default: 'async-storage' }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseAuth } = require('../firebase-client');
      expect(getFirebaseAuth()).toBe(auth);
      expect(initializeApp).toHaveBeenCalledWith({
        apiKey: 'api-key',
        authDomain: 'project.firebaseapp.com',
        projectId: 'project-id',
        appId: 'app-id',
      });
      expect(getReactNativePersistence).toHaveBeenCalled();
      expect(initializeAuth).toHaveBeenCalledWith(app, { persistence });
      expect(getAuth).not.toHaveBeenCalled();
    });
  });

  it('initializes web auth with browser local persistence during initialization', () => {
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'api-key';
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'project.firebaseapp.com';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'project-id';
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'app-id';

    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'web-auth' };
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
        browserLocalPersistence,
        inMemoryPersistence,
        getReactNativePersistence: jest.fn(),
      }));
      jest.doMock('@react-native-async-storage/async-storage', () => ({ default: 'async-storage' }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseAuth } = require('../firebase-client');
      expect(getFirebaseAuth()).toBe(auth);
      expect(initializeAuth).toHaveBeenCalledWith(app, { persistence: browserLocalPersistence });
      expect(getAuth).not.toHaveBeenCalled();
    });
  });

  it('reuses existing web auth instance when already initialized', () => {
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'api-key';
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'project.firebaseapp.com';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'project-id';
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'app-id';

    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'existing-auth' };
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
        browserLocalPersistence,
        getReactNativePersistence: jest.fn(),
      }));
      jest.doMock('@react-native-async-storage/async-storage', () => ({ default: 'async-storage' }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseAuth } = require('../firebase-client');
      expect(getFirebaseAuth()).toBe(auth);
      expect(getAuth).toHaveBeenCalledWith(app);
    });
  });

  it('falls back gracefully when browser persistent storage is unavailable', () => {
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'api-key';
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'project.firebaseapp.com';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'project-id';
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'app-id';

    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'memory-auth' };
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
        browserLocalPersistence,
        inMemoryPersistence,
        getReactNativePersistence: jest.fn(),
      }));
      jest.doMock('@react-native-async-storage/async-storage', () => ({ default: 'async-storage' }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'web' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseAuth } = require('../firebase-client');
      expect(getFirebaseAuth()).toBe(auth);
      expect(initializeAuth).toHaveBeenNthCalledWith(1, app, { persistence: browserLocalPersistence });
      expect(initializeAuth).toHaveBeenNthCalledWith(2, app, { persistence: inMemoryPersistence });
      expect(getAuth).not.toHaveBeenCalled();
    });
  });

  it('reuses existing native auth instance when already initialized', () => {
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'api-key';
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'project.firebaseapp.com';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'project-id';
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'app-id';

    jest.isolateModules(() => {
      const app = { name: 'app' };
      const auth = { name: 'existing-native-auth' };
      const persistence = { name: 'persistence' };
      const initializeApp = jest.fn(() => app);
      const initializeAuth = jest.fn(() => {
        throw { code: 'auth/already-initialized' };
      });
      const getReactNativePersistence = jest.fn(() => persistence);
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
      jest.doMock('@react-native-async-storage/async-storage', () => ({ default: 'async-storage' }));
      jest.doMock('react-native', () => ({ Platform: { OS: 'ios' } }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getFirebaseAuth } = require('../firebase-client');
      expect(getFirebaseAuth()).toBe(auth);
      expect(getAuth).toHaveBeenCalledWith(app);
    });
  });
});
