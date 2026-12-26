import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';

import { useAuth } from './auth-context';

type Props = { theme: typeof Colors.light };

export function DeleteAccountCard({ theme }: Props) {
  const { deleteAccount } = useAuth();
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canDelete = confirmText.trim().toUpperCase() === 'DELETE' && !busy;

  async function runDelete() {
    setError('');
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Type DELETE to confirm account deletion.');
      return;
    }
    setBusy(true);
    try {
      await deleteAccount();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Account deletion failed. Please try again.');
      setBusy(false);
    }
  }

  function onPress() {
    const message =
      'This will close your QuoteFlow account and sign you out. Financial records (quotations/invoices/numbering) are retained for legal/audit purposes. This cannot be undone.';
    if (Platform.OS === 'web') {
      const ok = typeof window !== 'undefined' ? window.confirm(message) : false;
      if (ok) void runDelete();
      return;
    }
    Alert.alert('Delete account?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => void runDelete() },
    ]);
  }

  return (
    <View style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
      <Text style={[styles.title, { color: theme.text }]}>Delete account</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>
        Closing your account disables sign-in and removes personal profile details from active use. Quotations, invoices,
        numbering, and required financial/audit records are retained.
      </Text>
      <Text style={[styles.label, { color: theme.text }]}>Type DELETE to confirm</Text>
      <TextInput
        accessibilityLabel="Type DELETE to confirm account deletion"
        value={confirmText}
        onChangeText={setConfirmText}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="DELETE"
        placeholderTextColor={theme.placeholder}
        style={[styles.input, { borderColor: theme.outline, color: theme.text, backgroundColor: theme.background }]}
      />
      {error ? <Text accessibilityRole="alert" style={[styles.error, { color: theme.accent }]}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete account and close access"
        disabled={!canDelete}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          {
            borderColor: theme.outline,
            backgroundColor: theme.background,
            opacity: !canDelete ? 0.5 : pressed ? 0.85 : 1,
          },
        ]}>
        <Text style={[styles.buttonText, { color: theme.accent }]}>{busy ? 'Deleting account...' : 'Delete account'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: Spacing.two, gap: Spacing.one },
  title: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '700' },
  body: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: Fonts.sans, fontSize: 12, fontWeight: '600', marginTop: 4 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: Spacing.two, fontFamily: Fonts.sans, fontSize: 14 },
  error: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 17 },
  button: { minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  buttonText: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '700' },
});
