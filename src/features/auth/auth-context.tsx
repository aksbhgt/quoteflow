import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from 'firebase/auth';

import type { BusinessProfile } from '@/features/business-profile/types';
import { cacheBusinessProfile, getBusinessProfile } from '@/features/business-profile/business-profile-storage';

import {
  bootstrapBusinessAccount,
  businessProfileFromRemote,
  deleteCurrentAccount,
  exchangeEmailConfirmationCode,
  getExistingBusinessProfile,
  recoverStoredBootstrap,
  restoreSession,
  resendVerificationEmail as resendVerificationEmailRequest,
  signIn as signInWithPassword,
  signOut as signOutCurrentUser,
  signUp as signUpWithPassword,
  subscribeToAuthUserChanges,
} from './auth-service';
import { clearUserLocalBusinessData } from './local-data-cleanup';
import type { AccountStatus } from './auth-state';

type AuthContextValue = {
  user: User | null;
  isLoading: boolean;
  accountStatus: AccountStatus;
  accountError: string | null;
  authConfigurationError: string | null;
  localProfile: BusinessProfile | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<boolean>;
  resendVerificationEmail: (email: string, password: string) => Promise<'sent' | 'already-verified'>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  completeBootstrap: (profile: BusinessProfile) => Promise<void>;
  retryBootstrap: () => Promise<void>;
  exchangeConfirmationCode: (code: string) => Promise<void>;
  syncLocalProfile: (profile: BusinessProfile) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function messageFromError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'An unexpected authentication error occurred.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>('checking');
  const [accountError, setAccountError] = useState<string | null>(null);
  const [authConfigurationError, setAuthConfigurationError] = useState<
    string | null
  >(null);
  const [localProfile, setLocalProfile] = useState<BusinessProfile | null>(null);
  const userRef = useRef<User | null>(null);
  const generationRef = useRef(0);

  const initializeAccount = useCallback(
    async (currentUser: User, generation: number) => {
      try {
        const remoteProfile = await getExistingBusinessProfile();
        if (remoteProfile) {
          if (generationRef.current !== generation) return;
          const profile = businessProfileFromRemote(remoteProfile);
          setAccountError(null);
          setLocalProfile(profile);
          setAccountStatus('ready');
          void cacheBusinessProfile({
            ...profile,
            gstin: profile.gstin ?? '',
          }).catch(() => undefined);
          return;
        }

        const recoveredProfile = await recoverStoredBootstrap(currentUser.uid);
        if (recoveredProfile) {
          if (generationRef.current !== generation) return;
          const profile = businessProfileFromRemote(recoveredProfile);
          setAccountError(null);
          setLocalProfile(profile);
          setAccountStatus('ready');
          void cacheBusinessProfile({
            ...profile,
            gstin: profile.gstin ?? '',
          }).catch(() => undefined);
          return;
        }

        const profile = await getBusinessProfile();
        if (generationRef.current !== generation) return;
        setLocalProfile(profile);
        if (!profile) {
          setAccountStatus('profile-required');
          return;
        }

        await bootstrapBusinessAccount(currentUser.uid, profile);
        if (generationRef.current !== generation) return;
        setAccountError(null);
        setAccountStatus('ready');
      } catch (error) {
        if (generationRef.current !== generation) return;
        setAccountError(messageFromError(error));
        setAccountStatus('error');
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    let receivedAuthEvent = false;
    let currentUserId: string | null | undefined;

    function handleUser(nextUser: User | null) {
      const verifiedUser = nextUser?.emailVerified ? nextUser : null;
      const nextUserId = verifiedUser?.uid ?? null;
      if (nextUserId === currentUserId && currentUserId !== undefined) {
        setUser(verifiedUser);
        userRef.current = verifiedUser;
        return;
      }

      const previousUserId =
        typeof currentUserId === 'string' ? currentUserId : null;
      currentUserId = nextUserId;
      const generation = ++generationRef.current;
      userRef.current = verifiedUser;
      setUser(verifiedUser);
      setIsLoading(false);
      setAuthConfigurationError(null);
      setAccountError(null);
      setLocalProfile(null);

      // Defense-in-depth: if auth switches accounts (or drops to signed-out)
      // outside the explicit signOut/delete flows, clear the previous user's
      // cached business data so it cannot be exposed on a shared device.
      if (previousUserId && previousUserId !== nextUserId) {
        void clearUserLocalBusinessData(previousUserId).catch(() => {
          // Best-effort; never block the new auth state.
        });
      }

      if (!verifiedUser) {
        setAccountStatus('checking');
        return;
      }

      setAccountStatus('checking');
      setTimeout(() => {
        if (active) void initializeAccount(verifiedUser, generation);
      }, 0);
    }

    try {
      const unsubscribe = subscribeToAuthUserChanges((nextUser) => {
        receivedAuthEvent = true;
        handleUser(nextUser);
      });

      void restoreSession()
        .then((restoredUser) => {
          if (active && !receivedAuthEvent) handleUser(restoredUser);
        })
        .catch((error: unknown) => {
          if (!active || receivedAuthEvent) return;
          setIsLoading(false);
          setAuthConfigurationError(messageFromError(error));
        });

      return () => {
        active = false;
        unsubscribe();
      };
    } catch (error) {
      setTimeout(() => {
        if (!active) return;
        setIsLoading(false);
        setAuthConfigurationError(messageFromError(error));
      }, 0);
      return () => {
        active = false;
      };
    }
  }, [initializeAccount]);

  const signIn = useCallback((email: string, password: string) => {
    setAuthConfigurationError(null);
    return signInWithPassword(email, password);
  }, []);

  const signUp = useCallback((email: string, password: string) => {
    setAuthConfigurationError(null);
    return signUpWithPassword(email, password);
  }, []);

  const signOut = useCallback(async () => {
    const userId = userRef.current?.uid ?? null;
    try {
      await signOutCurrentUser(userId);
    } finally {
      // Always reset local auth state. Firebase sign-out happens inside
      // signOutCurrentUser before local cleanup; even if local cleanup fails,
      // keeping stale in-memory auth state would be unsafe/confusing.
      generationRef.current += 1;
      userRef.current = null;
      setUser(null);
      setAccountStatus('checking');
      setAccountError(null);
      setLocalProfile(null);
    }
  }, []);

  const deleteAccount = useCallback(async () => {
    const userId = userRef.current?.uid ?? null;
    if (!userId) throw new Error('Sign in before deleting your account.');
    await deleteCurrentAccount(userId);
    generationRef.current += 1;
    userRef.current = null;
    setUser(null);
    setAccountStatus('checking');
    setAccountError(null);
    setLocalProfile(null);
  }, []);

  const completeBootstrap = useCallback(async (profile: BusinessProfile) => {
    const currentUser = userRef.current;
    if (!currentUser) throw new Error('Sign in before creating an account.');

    setLocalProfile(profile);
    setAccountError(null);
    setAccountStatus('checking');
    const generation = generationRef.current;
    try {
      await bootstrapBusinessAccount(currentUser.uid, profile);
      if (generationRef.current !== generation) return;
      setAccountStatus('ready');
    } catch (error) {
      if (generationRef.current === generation) {
        setAccountError(messageFromError(error));
        setAccountStatus('error');
      }
      throw error;
    }
  }, []);

  const retryBootstrap = useCallback(async () => {
    const currentUser = userRef.current;
    if (!currentUser) throw new Error('Sign in before creating an account.');

    setAccountError(null);
    setAccountStatus('checking');
    const generation = generationRef.current;
    await initializeAccount(currentUser, generation);
  }, [initializeAccount]);

  const resendVerificationEmail = useCallback((email: string, password: string) => {
    setAuthConfigurationError(null);
    return resendVerificationEmailRequest(email, password);
  }, []);

  const exchangeConfirmationCode = useCallback((code: string) => {
    return exchangeEmailConfirmationCode(code);
  }, []);

  const syncLocalProfile = useCallback((profile: BusinessProfile) => {
    setLocalProfile(profile);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      accountStatus,
      accountError,
      authConfigurationError,
      localProfile,
      signIn,
      signUp,
      resendVerificationEmail,
      signOut,
      deleteAccount,
      completeBootstrap,
      retryBootstrap,
      exchangeConfirmationCode,
      syncLocalProfile,
    }),
    [
      user,
      isLoading,
      accountStatus,
      accountError,
      authConfigurationError,
      localProfile,
      signIn,
      signUp,
      resendVerificationEmail,
      signOut,
      deleteAccount,
      completeBootstrap,
      retryBootstrap,
      exchangeConfirmationCode,
      syncLocalProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
