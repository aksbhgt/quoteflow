import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AmbientBackground } from '@/components/ui/ambient-background';
import { BrandLogo } from '@/components/brand-logo';
import { Reveal } from '@/components/ui/motion';
import { PasswordField } from '@/components/ui/password-field';
import { Colors, Fonts, Spacing, Surfaces } from '@/constants/theme';
import LegacyDataRecoveryPanel from '@/features/legacy-data-recovery/legacy-data-recovery-panel';
import { InstallPwaCard } from '@/features/pwa/install-pwa-card';

import { useAuth } from './auth-context';

type Mode = 'sign-in' | 'sign-up';

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Authentication failed. Please try again.';
}

export default function SignInScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const { signIn, signUp, resendVerificationEmail, authConfigurationError } = useAuth();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit() {
    setError('');
    setNotice('');
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'sign-in') {
        await signIn(email, password);
      } else {
        const confirmationRequired = await signUp(email, password);
        if (confirmationRequired) {
          setNotice(
            'Check your email to confirm your account, then return here to sign in.'
          );
        }
      }
    } catch (submitError) {
      setError(errorText(submitError));
    } finally {
      setBusy(false);
    }
  }

  async function handleResendVerification() {
    setError('');
    setNotice('');
    if (!email.trim() || !password) {
      setError('Enter your email and password to resend the verification email.');
      return;
    }

    setBusy(true);
    try {
      const result = await resendVerificationEmail(email, password);
      if (result === 'already-verified') {
        setNotice('This email is already verified. You can sign in.');
      } else {
        setNotice('Verification email sent. Check your inbox, then return here to sign in.');
      }
    } catch (submitError) {
      setError(errorText(submitError));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'sign-in' ? 'Welcome back' : 'Create your account';

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <AmbientBackground />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Reveal>
        <View style={styles.brandRow}>
          <BrandLogo size={44} />
          <Text style={[styles.brand, { color: theme.accent }]}>quoteflow.</Text>
        </View>
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.description, { color: theme.textSecondary }]}>
          Sign in to access your business workspace.
        </Text>

        </Reveal>

        <View style={styles.installCardWrap}>
          <InstallPwaCard theme={theme} />
        </View>

        <Reveal index={1}>
        <View dataSet={{ qf: 'glass' }} style={styles.formCard}>
        <Text style={[styles.label, { color: theme.text }]}>Email</Text>
        <TextInput
          accessibilityLabel="Email"
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={theme.placeholder}
          style={[
            styles.input,
            {
              color: theme.text,
              backgroundColor: theme.backgroundElement,
              borderColor: theme.outlineSoft,
            },
          ]}
          textContentType="emailAddress"
          value={email}
        />

        <Text style={[styles.label, { color: theme.text }]}>Password</Text>
        <PasswordField
          accessibilityLabel="Password"
          autoCapitalize="none"
          autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
          onChangeText={setPassword}
          onSubmitEditing={() => void submit()}
          placeholder={mode === 'sign-up' ? 'Create a password' : 'Enter your password'}
          placeholderTextColor={theme.placeholder}
          style={[
            styles.input,
            {
              color: theme.text,
              backgroundColor: theme.backgroundElement,
              borderColor: theme.outlineSoft,
            },
          ]}
          textContentType={mode === 'sign-up' ? 'newPassword' : 'password'}
          value={password}
        />

        {authConfigurationError ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.accent }]}>
            {authConfigurationError}
          </Text>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.accent }]}>
            {error}
          </Text>
        ) : null}
        {notice ? (
          <Text accessibilityRole="status" style={[styles.message, { color: theme.success }]}>
            {notice}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void submit()}
          style={[
            styles.primaryButton,
            { backgroundColor: theme.accent, opacity: busy ? 0.7 : 1 },
          ]}>
          {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
          <Text style={styles.primaryButtonText}>
            {busy
              ? 'Please wait...'
              : mode === 'sign-in'
                ? 'Sign in'
                : 'Create account'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => {
            setMode((current) =>
              current === 'sign-in' ? 'sign-up' : 'sign-in'
            );
            setError('');
            setNotice('');
          }}
          style={styles.switchMode}>
          <Text style={[styles.switchModeText, { color: theme.accent }]}>
            {mode === 'sign-in'
              ? 'New to QuoteFlow? Create an account'
              : 'Already have an account? Sign in'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void handleResendVerification()}
          style={styles.switchMode}>
          <Text style={[styles.switchModeText, { color: theme.textSecondary }]}>
            Resend verification email
          </Text>
        </Pressable>

        </View>
        </Reveal>

        <LegacyDataRecoveryPanel />
        <Link href="/privacy" style={styles.privacyLink}>
          <Text style={[styles.switchModeText, { color: theme.textSecondary }]}>Privacy Policy</Text>
        </Link>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  formCard: {
    ...Surfaces.glass,
    ...Surfaces.raised,
    borderRadius: 24,
    padding: Spacing.four,
    marginTop: Spacing.three,
  },
  container: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginBottom: Spacing.four,
  },
  brand: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: '700', color: Colors.light.accent, },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: Spacing.one,
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: Spacing.four,
  },
  label: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: Spacing.two,
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.sans,
    fontSize: 16,
    marginBottom: Spacing.three,
    borderRadius: 14,
  },
  message: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.three,
  },
  primaryButton: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.one,
    borderRadius: 14,
    flexDirection: 'row',
    gap: Spacing.two,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  switchMode: {
    alignSelf: 'center',
    padding: Spacing.three,
  },
  switchModeText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  installCardWrap: {
    marginTop: Spacing.two,
  },
  privacyLink: {
    alignSelf: 'center',
    paddingVertical: Spacing.two,
  },
});
