export type AccountStatus =
  | 'checking'
  | 'profile-required'
  | 'ready'
  | 'error';

export type AuthRouteState = 'loading' | 'auth' | 'bootstrap' | 'app';

export function getAuthRouteState(
  isLoading: boolean,
  user: { uid: string } | null,
  accountStatus: AccountStatus
): AuthRouteState {
  if (isLoading) return 'loading';
  if (!user) return 'auth';
  if (accountStatus === 'ready') return 'app';
  return 'bootstrap';
}
