import * as Crypto from 'expo-crypto';

import { ApiRequestError, authenticatedApiRequest } from './api-client';

/** Unconfirmed creates, so that retrying one replays it on the server. */
const unconfirmed = new Map<string, { idempotencyKey: string; body: unknown }>();

export async function retrySafeCreate<T>(path: string, identity: unknown, body: unknown): Promise<T> {
  const signature = `${path} ${JSON.stringify(identity)}`;
  const request = unconfirmed.get(signature) ?? { idempotencyKey: Crypto.randomUUID(), body };
  unconfirmed.set(signature, request);
  try {
    const result = await authenticatedApiRequest<T>({ path, method: 'POST', ...request });
    unconfirmed.delete(signature);
    return result;
  } catch (error) {
    // No response or a server fault: the create may have committed. Keep the key.
    const uncertain = error instanceof ApiRequestError && (error.status === 0 || error.status >= 500);
    if (!uncertain) unconfirmed.delete(signature);
    throw error;
  }
}
