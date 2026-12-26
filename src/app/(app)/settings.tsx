import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

import { AmbientBackground } from '@/components/ui/ambient-background';
import { ScreenTransition } from '@/components/ui/motion';
import { Colors, Fonts, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import BusinessProfileScreen from '@/features/business-profile/business-profile-screen';
import LegacyDataRecoveryPanel from '@/features/legacy-data-recovery/legacy-data-recovery-panel';
import { InstallPwaCard } from '@/features/pwa/install-pwa-card';
import { DeleteAccountCard } from '@/features/auth/delete-account-card';
import { Link } from 'expo-router';

export default function SettingsScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSignOut() {
    setError('');
    setBusy(true);
    try {
      await signOut();
    } catch (signOutError) {
      setError(
        signOutError instanceof Error
          ? signOutError.message
          : 'Could not sign out. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <View style={[styles.footer, { borderTopColor: theme.border }]}>
      <LegacyDataRecoveryPanel />
      <View style={styles.installCardWrap}>
        <InstallPwaCard theme={theme} />
      </View>
      <View style={styles.installCardWrap}>
        <DeleteAccountCard theme={theme} />
      </View>
      <Link href="/privacy" style={styles.privacyLink}>
        <Text style={[styles.privacyLinkText, { color: theme.textSecondary }]}>Privacy Policy</Text>
      </Link>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.accent }]}>
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void handleSignOut()}
        style={[styles.button, { borderColor: theme.outline, backgroundColor: theme.backgroundElement }]}>
        <Text style={[styles.buttonText, { color: theme.accent }]}>
          {busy ? 'Signing out...' : 'Sign out'}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <AmbientBackground />
      <ScreenTransition>
        <BusinessProfileScreen footer={footer} />
      </ScreenTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  footer: {
    marginTop: Spacing.four,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  button: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    marginBottom: Spacing.two,
  },
  installCardWrap: {
    marginBottom: Spacing.two,
  },
  privacyLink: {
    alignSelf: 'center',
    paddingVertical: Spacing.two,
    marginBottom: Spacing.one,
  },
  privacyLinkText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    textDecorationLine: 'underline',
  },
});
