import { ApiRequestError, authenticatedApiRequest } from '../api-client';
import { getExistingBusinessProfile } from '../auth-service';
import { retrySafeCreate } from '../retry-safe-create';

jest.mock('../api-client', () => ({
  ApiRequestError: class extends Error {
    status: number;
    code?: string;
    constructor(httpStatus: number, message: string, errorCode?: string) {
      super(message);
      this.status = httpStatus;
      this.code = errorCode;
    }
  },
  authenticatedApiRequest: jest.fn(),
}));
jest.mock('../firebase-client', () => ({ getFirebaseAuth: jest.fn() }));
let mockNext = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockNext}` }));

const request = authenticatedApiRequest as jest.Mock;
const keys = () => request.mock.calls.map((call) => call[0].idempotencyKey);
const create = () => retrySafeCreate('/api/clients', { name: 'A' }, { client: { name: 'A' } });

beforeEach(() => request.mockReset());

test('a retry after a lost response reuses the idempotency key', async () => {
  request.mockRejectedValueOnce(new ApiRequestError(0, 'offline')).mockResolvedValue({});
  await expect(create()).rejects.toThrow('offline');
  await create();
  expect(keys()[1]).toBe(keys()[0]);
  await create();
  expect(keys()[2]).not.toBe(keys()[0]);
});

test('a rejected request gets a new key', async () => {
  request.mockRejectedValueOnce(new ApiRequestError(422, 'bad')).mockResolvedValue({});
  await expect(create()).rejects.toThrow('bad');
  await create();
  expect(keys()[1]).not.toBe(keys()[0]);
});

test('a user without an account is treated as having no profile', async () => {
  request.mockRejectedValue(new ApiRequestError(403, 'Account is not provisioned.', 'ACCOUNT_NOT_FOUND'));
  await expect(getExistingBusinessProfile()).resolves.toBeNull();
});

test('a closed account is still an error', async () => {
  request.mockRejectedValue(new ApiRequestError(403, 'Account is closed.', 'ACCOUNT_CLOSED'));
  await expect(getExistingBusinessProfile()).rejects.toThrow('closed');
});
