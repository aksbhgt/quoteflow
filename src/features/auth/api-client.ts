import { onAuthStateChanged } from 'firebase/auth';

import { getFirebaseAuth } from './firebase-client';

export class ApiConfigurationError extends Error {
  constructor() {
    super('The API is not configured. Set EXPO_PUBLIC_API_URL.');
    this.name = 'ApiConfigurationError';
  }
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

type ApiErrorBody = {
  detail?: string | { message?: string; code?: string };
  message?: string;
  code?: string;
};

function apiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!value) throw new ApiConfigurationError();
  return value.replace(/\/+$/, '');
}

function messageFromErrorBody(body: unknown, fallback: string): string {
  if (typeof body === 'string' && body.trim()) return body;
  if (typeof body !== 'object' || body === null) return fallback;
  const record = body as ApiErrorBody;
  if (typeof record.detail === 'string' && record.detail) return record.detail;
  if (
    typeof record.detail === 'object' &&
    record.detail !== null &&
    !Array.isArray(record.detail) &&
    typeof (record.detail as { message?: string }).message === 'string' &&
    (record.detail as { message?: string }).message
  ) {
    return (record.detail as { message: string }).message;
  }
  if (Array.isArray(record.detail) && record.detail.length > 0) {
    const first = record.detail[0] as { msg?: unknown; loc?: unknown };
    if (first && typeof first.msg === 'string' && first.msg) {
      const loc = Array.isArray(first.loc) ? first.loc.filter((p) => p !== 'body').join('.') : '';
      return loc ? `${loc}: ${first.msg}` : first.msg;
    }
  }
  if (typeof record.message === 'string' && record.message) return record.message;
  return fallback;
}

function codeFromErrorBody(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const record = body as ApiErrorBody;
  if (
    typeof record.detail === 'object' &&
    record.detail !== null &&
    typeof record.detail.code === 'string'
  ) {
    return record.detail.code;
  }
  if (typeof record.code === 'string') return record.code;
  return undefined;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function waitForCurrentUser() {
  const auth = getFirebaseAuth();
  if (auth.currentUser) return auth.currentUser;

  return new Promise<ReturnType<typeof getFirebaseAuth>['currentUser']>((resolve) => {
    let settled = false;
    let unsubscribe: () => void = () => undefined;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(getFirebaseAuth().currentUser);
    }, 5000);

    unsubscribe = onAuthStateChanged(auth, (user) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribe();
      resolve(user);
    });
  });
}

async function getVerifiedIdToken(): Promise<string> {
  const user = await waitForCurrentUser();
  if (!user) {
    throw new ApiRequestError(401, 'Sign in before making this request.', 'UNAUTHENTICATED');
  }

  // Force refresh to avoid stale/missing tokens after auth restore or verification.
  let token = '';
  try {
    token = await user.getIdToken(true);
  } catch {
    // Fall back to cached token when refresh is unavailable.
    token = await user.getIdToken();
  }
  if (typeof token !== 'string' || token.trim().length === 0) {
    token = await user.getIdToken();
  }
  if (typeof token !== 'string' || token.trim().length === 0) {
    throw new ApiRequestError(
      401,
      'Your session could not be verified. Please sign in again.',
      'AUTH_TOKEN_UNAVAILABLE'
    );
  }

  return token;
}

function isNetworkFailure(error: unknown): boolean {
  if (error instanceof ApiRequestError || error instanceof ApiConfigurationError) return false;
  if (error instanceof TypeError) return true;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
    return message.includes('network request failed') || message.includes('failed to fetch');
  }
  return false;
}

export async function authenticatedApiRequest<T>(options: {
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
}): Promise<T> {
  const token = await getVerifiedIdToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${options.path}`, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    if (isNetworkFailure(error)) {
      throw new ApiRequestError(
        0,
        'Could not reach the server. Check your connection and API URL (use your computer LAN IP for physical Android devices, not localhost).',
        'NETWORK_ERROR'
      );
    }
    throw error;
  }

  const body = await parseResponseBody(response);
  if (!response.ok) {
    const code = codeFromErrorBody(body);
    const fallback =
      response.status === 401
        ? 'Your session is no longer valid. Please sign in again.'
        : response.status === 403
          ? 'You do not have access to this resource.'
          : response.status === 404
            ? 'The requested resource was not found.'
            : response.status === 409
              ? 'This request conflicts with the current server state.'
              : 'The request failed.';
    throw new ApiRequestError(response.status, messageFromErrorBody(body, fallback), code);
  }

  return body as T;
}
