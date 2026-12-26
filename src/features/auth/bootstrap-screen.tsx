import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AmbientBackground } from '@/components/ui/ambient-background';
import { Reveal } from '@/components/ui/motion';
import { Colors, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import BusinessProfileForm from '@/features/business-profile/business-profile-form';
import { saveBusinessProfile } from '@/features/business-profile/business-profile-storage';
import type { BusinessProfileFormData } from '@/features/business-profile/types';

import { useAuth } from './auth-context';

const EMPTY_PROFILE: BusinessProfileFormData = {
  ownerName: '',
  businessName: '',
  registrationStatus: '',
  gstin: '',
  address: '',
  stateCode: '',
};

function profileFormData(
  profile: NonNullable<ReturnType<typeof useAuth>['localProfile']>
): BusinessProfileFormData {
  return {
    ...profile,
    gstin: profile.gstin ?? '',
  };
}

export default function BootstrapScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const {
    accountStatus,
    accountError,
    localProfile,
    completeBootstrap,
    retryBootstrap,
    signOut,
  } = useAuth();
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(data: BusinessProfileFormData) {
    const profile = await saveBusinessProfile(data);
    await completeBootstrap(profile);
  }

  async function retry() {
    setActionError('');
    setBusy(true);
    try {
      await retryBootstrap();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Account setup failed. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (accountStatus === 'checking') {
    return (
      <SafeAreaView style={[styles.loading, { backgroundColor: theme.background }]}>
        <ActivityIndicator color={theme.accent} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          Setting up your account...
        </Text>
      </SafeAreaView>
    );
  }

  if (accountStatus === 'error') {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <AmbientBackground />
        <Reveal style={styles.errorContainer}>
          <Text style={[styles.title, { color: theme.text }]}>
            Account setup needs attention
          </Text>
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.accent }]}>
            {actionError || accountError || 'We could not finish account setup.'}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void retry()}
            style={[
              styles.button,
              { backgroundColor: theme.accent, opacity: busy ? 0.7 : 1 },
            ]}>
            <Text style={styles.buttonText}>
              {busy ? 'Retrying...' : 'Retry setup'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void signOut()}
            style={styles.signOut}>
            <Text style={[styles.signOutText, { color: theme.textSecondary }]}>
              Sign out
            </Text>
          </Pressable>
        </Reveal>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <AmbientBackground />
      <Reveal style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>
          Set up your business
        </Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          This profile will be linked to your authenticated QuoteFlow account.
        </Text>
      </Reveal>
      <BusinessProfileForm
        initialValues={localProfile ? profileFormData(localProfile) : EMPTY_PROFILE}
        onSubmit={submit}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => void signOut()}
        style={styles.signOut}>
        <Text style={[styles.signOutText, { color: theme.textSecondary }]}>
          Sign out
        </Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  loadingText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
  },
  header: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.four,
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: Spacing.one,
  },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
  },
  errorContainer: {
    width: '100%',
    maxWidth: 480,
    flex: 1,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  message: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.three,
  },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  buttonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },
  signOut: {
    alignSelf: 'center',
    padding: Spacing.three,
  },
  signOutText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
  },
});
