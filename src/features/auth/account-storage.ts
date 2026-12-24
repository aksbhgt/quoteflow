import { getFirebaseAuth } from './firebase-client';

export class AccountStorageAccessError extends Error {
  constructor() {
    super('Sign in before accessing local business data.');
    this.name = 'AccountStorageAccessError';
  }
}

// Read the identity from Firebase's authenticated user; never accept it from UI input.
export async function getAccountStoragePrefix(): Promise<string> {
  const user = getFirebaseAuth().currentUser;
  if (!user || !user.emailVerified) throw new AccountStorageAccessError();

  return `@quoteflow/accounts/${encodeURIComponent(user.uid)}/`;
}

export function accountStorageKey(prefix: string, legacyKey: string): string {
  return `${prefix}${legacyKey.replace(/^@quoteflow\//, '')}`;
}
