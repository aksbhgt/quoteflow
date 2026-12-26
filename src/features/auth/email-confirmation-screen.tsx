import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { Link, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AmbientBackground } from '@/components/ui/ambient-background';
import { Reveal } from '@/components/ui/motion';
import { Colors, Fonts, Spacing, Surfaces } from '@/constants/theme';

import { useAuth } from './auth-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default function EmailConfirmationScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const params = useLocalSearchParams<{
    code?: string | string[];
    oobCode?: string | string[];
    mode?: string | string[];
    error?: string | string[];
    error_description?: string | string[];
  }>();
  const { exchangeConfirmationCode } = useAuth();
  const [result, setResult] = useState<{
    key: string;
    message: string;
    error: boolean;
  } | null>(null);

  const mode = firstParam(params.mode);
  const oobCode = firstParam(params.oobCode) ?? firstParam(params.code);
  const queryError = firstParam(params.error);
  const description = firstParam(params.error_description);

  useEffect(() => {
    let active = true;
    if (!oobCode || queryError) return;
    if (mode && mode !== 'verifyEmail') return;

    const key = `${mode ?? 'verifyEmail'}:${oobCode}`;
    void exchangeConfirmationCode(oobCode)
      .then(() => {
        if (active) {
          setResult({
            key,
            message: 'Email confirmed. You can sign in to your account now.',
            error: false,
          });
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setResult({
          key,
          message:
            error instanceof Error
              ? error.message
              : 'Email confirmation failed. Request a new confirmation email.',
          error: true,
        });
      });

    return () => {
      active = false;
    };
  }, [exchangeConfirmationCode, mode, oobCode, queryError]);

  const unsupportedMode = Boolean(mode && mode !== 'verifyEmail');
  const message = queryError
    ? description || queryError
    : unsupportedMode
      ? 'This email action is not supported in the app.'
      : !oobCode
        ? 'The confirmation link is missing its verification code.'
        : result?.key === `${mode ?? 'verifyEmail'}:${oobCode}`
          ? result.message
          : 'Confirming your email...';
  const hasError = Boolean(
    queryError ||
      unsupportedMode ||
      !oobCode ||
      (result && result.key === `${mode ?? 'verifyEmail'}:${oobCode}` && result.error)
  );

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <AmbientBackground />
      <View style={styles.container}>
        <Reveal style={styles.card}>
        <Text
          accessibilityRole={hasError ? 'alert' : 'status'}
          style={[styles.message, { color: hasError ? theme.accent : theme.text }]}>
          {message}
        </Text>
        <Link href="/auth/sign-in" asChild>
          <Pressable accessibilityRole="button" style={styles.linkButton}>
            <Text style={[styles.link, { color: theme.accent }]}>
              {hasError ? 'Return to sign in' : 'Continue to sign in'}
            </Text>
          </Pressable>
        </Link>
        </Reveal>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.three,
  },
  card: {
    ...Surfaces.glass,
    ...Surfaces.raised,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 24,
    padding: Spacing.four,
  },
  message: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  linkButton: {
    alignSelf: 'center',
    padding: Spacing.three,
  },
  link: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
});
