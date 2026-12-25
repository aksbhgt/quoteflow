import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';

import { usePwaInstall } from './use-pwa-install';
import { getPwaInstallUiState } from './pwa-install-state';

type Props = {
  theme: typeof Colors.light;
  compact?: boolean;
};

export function InstallPwaCard({ theme, compact = false }: Props) {
  const {
    isSupportedPlatform,
    installed,
    canPrompt,
    showIosInstructions,
    showAndroidFallback,
    installing,
    promptInstall,
  } = usePwaInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  const uiState = getPwaInstallUiState({
    isSupportedPlatform,
    installed,
    canPrompt,
    showIosInstructions,
    showAndroidFallback,
  });

  if (uiState === 'hidden') return null;

  if (uiState === 'installed') {
    return (
      <View
        testID="pwa-installed"
        style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
        <Text style={[styles.title, { color: theme.text }]}>App installed</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>
          QuoteFlow is installed on this device.
        </Text>
      </View>
    );
  }

  if (uiState === 'native-prompt') {
    return (
      <View style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
        <View style={styles.row}>
          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.text }]}>Install QuoteFlow</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Add the app to your device for quicker access.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Install QuoteFlow"
            disabled={installing}
            onPress={() => void promptInstall()}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: theme.accent,
                opacity: installing ? 0.7 : pressed ? 0.85 : 1,
              },
            ]}>
            <Text style={styles.buttonText}>{installing ? 'Installing...' : 'Install'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (uiState === 'ios-instructions') {
    return (
      <View style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
        <View style={styles.row}>
          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.text }]}>Install QuoteFlow</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              On iPhone/iPad: tap Share, then “Add to Home Screen”.
            </Text>
          </View>
          {!compact ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showInstructions ? 'Hide install instructions' : 'Show install instructions'}
              onPress={() => setShowInstructions((v) => !v)}
              style={({ pressed }) => [
                styles.secondaryButton,
                { borderColor: theme.outline, opacity: pressed ? 0.8 : 1 },
              ]}>
              <Text style={[styles.secondaryButtonText, { color: theme.accent }]}>
                {showInstructions ? 'Hide' : 'How'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {(showInstructions || compact) ? (
          <Text style={[styles.instructions, { color: theme.textSecondary }]}>
            1. Tap the Share button in Safari.
            {'\n'}2. Scroll and tap “Add to Home Screen”.
            {'\n'}3. Tap “Add” to install QuoteFlow.
          </Text>
        ) : null}
      </View>
    );
  }

  if (uiState === 'android-fallback') {
    return (
      <View
        testID="pwa-android-fallback"
        style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
        <View style={styles.row}>
          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.text }]}>Install QuoteFlow</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              In Chrome, open the menu then tap “Install app” or “Add to Home screen”.
            </Text>
          </View>
          {!compact ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showInstructions ? 'Hide install instructions' : 'Show install instructions'}
              onPress={() => setShowInstructions((v) => !v)}
              style={({ pressed }) => [
                styles.secondaryButton,
                { borderColor: theme.outline, opacity: pressed ? 0.8 : 1 },
              ]}>
              <Text style={[styles.secondaryButtonText, { color: theme.accent }]}>
                {showInstructions ? 'Hide' : 'How'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {(showInstructions || compact) ? (
          <Text style={[styles.instructions, { color: theme.textSecondary }]}>
            1. Open the Chrome menu (⋮).
            {'\n'}2. Tap “Install app” or “Add to Home screen”.
            {'\n'}3. Confirm to install QuoteFlow.
          </Text>
        ) : null}
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: Spacing.two,
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  copy: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  instructions: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  button: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryButton: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
});
