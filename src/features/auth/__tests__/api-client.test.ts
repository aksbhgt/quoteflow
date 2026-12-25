import { authenticatedApiRequest, ApiRequestError } from '../api-client';

const mockGetFirebaseAuth = jest.fn();
const mockOnAuthStateChanged = jest.fn();

jest.mock('../firebase-client', () => ({
  getFirebaseAuth: () => mockGetFirebaseAuth(),
}));

jest.mock('firebase/auth', () => ({
  onAuthStateChanged: (...args: unknown[]) => mockOnAuthStateChanged(...args),
}));

describe('authenticatedApiRequest', () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com';
    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    mockOnAuthStateChanged.mockImplementation((_auth: unknown, cb: (u: unknown) => void) => {
      cb(null);
      return jest.fn();
    });
  });

  afterAll(() => {
    if (originalApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
    globalThis.fetch = originalFetch;
  });

  it('rejects when there is no authenticated user', async () => {
    mockGetFirebaseAuth.mockReturnValue({ currentUser: null });

    await expect(
      authenticatedApiRequest({ path: '/api/business-profile', method: 'GET' })
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('waits for auth restoration before sending an authenticated request', async () => {
    const getIdToken = jest.fn().mockResolvedValue('firebase-id-token');
    const restoredUser = { uid: 'user-1', emailVerified: true, getIdToken };
    mockGetFirebaseAuth.mockReturnValue({ currentUser: null });
    mockOnAuthStateChanged.mockImplementation((_auth: unknown, cb: (u: unknown) => void) => {
      cb(restoredUser);
      return jest.fn();
    });
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 'profile-1' }),
    });

    await expect(
      authenticatedApiRequest({ path: '/api/business-profile', method: 'GET' })
    ).resolves.toEqual({ id: 'profile-1' });

    expect(getIdToken).toHaveBeenCalledWith(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/api/business-profile',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer firebase-id-token',
        }),
      })
    );
  });

  it('does not send a request when token is unavailable', async () => {
    const getIdToken = jest.fn().mockResolvedValue('');
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'user-1', emailVerified: true, getIdToken },
    });

    await expect(
      authenticatedApiRequest({ path: '/api/business-profile', method: 'GET' })
    ).rejects.toMatchObject({ status: 401, code: 'AUTH_TOKEN_UNAVAILABLE' });

    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('maps network failures to an actionable ApiRequestError', async () => {
    const getIdToken = jest.fn().mockResolvedValue('firebase-id-token');
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'user-1', emailVerified: true, getIdToken },
    });
    (globalThis.fetch as jest.Mock).mockRejectedValue(new TypeError('Network request failed'));

    await expect(
      authenticatedApiRequest({ path: '/api/account/bootstrap', method: 'POST', body: { ok: true } })
    ).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });

    await expect(
      authenticatedApiRequest({ path: '/api/account/bootstrap', method: 'POST', body: { ok: true } })
    ).rejects.toThrow(/Could not reach the server/);
  });

  it('sends a Firebase bearer token and idempotency key', async () => {
    const getIdToken = jest.fn().mockResolvedValue('firebase-id-token');
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'user-1', emailVerified: true, getIdToken },
    });
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    });

    await expect(
      authenticatedApiRequest({
        path: '/api/account/bootstrap',
        method: 'POST',
        idempotencyKey: 'req-1',
        body: { profile: { owner_name: 'A' } },
      })
    ).resolves.toEqual({ ok: true });

    expect(getIdToken).toHaveBeenCalledWith(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/api/account/bootstrap',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer firebase-id-token',
          'Idempotency-Key': 'req-1',
        }),
      })
    );
  });

  it('maps 401, 403, 404, and 409 responses to ApiRequestError', async () => {
    const getIdToken = jest.fn().mockResolvedValue('firebase-id-token');
    mockGetFirebaseAuth.mockReturnValue({
      currentUser: { uid: 'user-1', emailVerified: true, getIdToken },
    });

    const cases = [
      { status: 401, code: 'INVALID_TOKEN' },
      { status: 403, code: 'FORBIDDEN' },
      { status: 404, code: 'NOT_FOUND' },
      { status: 409, code: 'VERSION_CONFLICT' },
    ];

    for (const testCase of cases) {
      (globalThis.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: testCase.status,
        text: async () =>
          JSON.stringify({ detail: { code: testCase.code, message: 'msg' } }),
      });

      await expect(
        authenticatedApiRequest({ path: '/api/business-profile', method: 'GET' })
      ).rejects.toEqual(expect.any(ApiRequestError));

      (globalThis.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: testCase.status,
        text: async () =>
          JSON.stringify({ detail: { code: testCase.code, message: 'msg' } }),
      });

      await expect(
        authenticatedApiRequest({ path: '/api/business-profile', method: 'GET' })
      ).rejects.toMatchObject({ status: testCase.status, code: testCase.code });
    }
  });
});
