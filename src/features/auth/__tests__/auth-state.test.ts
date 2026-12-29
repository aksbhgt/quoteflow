import { getAuthRouteState } from '../auth-state';

const user = { uid: 'user-1' };

describe('getAuthRouteState', () => {
  it('keeps routes unavailable while the persisted session is restoring', () => {
    expect(getAuthRouteState(true, null, 'checking')).toBe('loading');
  });

  it('sends an unauthenticated user to the auth routes', () => {
    expect(getAuthRouteState(false, null, 'checking')).toBe('auth');
  });

  it('keeps an authenticated user in loading while account status is unresolved', () => {
    expect(getAuthRouteState(false, user, 'checking')).toBe('loading');
  });

  it('requires account setup until bootstrap completes', () => {
    expect(getAuthRouteState(false, user, 'profile-required')).toBe('bootstrap');
    expect(getAuthRouteState(false, user, 'error')).toBe('bootstrap');
  });

  it('allows application routes only for a bootstrapped session', () => {
    expect(getAuthRouteState(false, user, 'ready')).toBe('app');
  });
});
