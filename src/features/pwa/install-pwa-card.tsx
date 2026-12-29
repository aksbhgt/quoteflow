import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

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
    isAndroid,
    installing,
    promptInstall,
  } = usePwaInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  // Native Expo app is already installed; PWA prompt is web-only.
  if (Platform.OS !== 'web') return null;

  const uiState = getPwaInstallUiState({
    isSupportedPlatform,
    installed,
    canPrompt,
    showIosInstructions,
  });

  if (uiState === 'hidden') return null;

  if (uiState === 'installed') {
    return (
      <View
        testID="pwa-installed"
        style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}
      >
        <View style={styles.row}>
          <View style={[styles.iconBadge, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
            <Text style={[styles.iconBadgeText, { color: theme.accent }]}>✓</Text>
          </View>
          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.text }]}>QuoteFlow installed</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              QuoteFlow is installed on this device and ready for quick access.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  if (uiState === 'native-prompt') {
    return (
      <View style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
        <View style={styles.row}>
          <View style={[styles.iconBadge, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
            <Text style={[styles.iconBadgeText, { color: theme.accent }]}>↓</Text>
          </View>
          <View style={styles.copy}>
            <Text style={[styles.title, { color: theme.text }]}>Install QuoteFlow</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              Install QuoteFlow on your device for quick access.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Install QuoteFlow app"
            disabled={installing}
            onPress={() => void promptInstall()}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: theme.accent,
                opacity: installing ? 0.7 : pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={styles.buttonText}>{installing ? 'Installing...' : 'Install app'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (uiState === 'ios-instructions') {
    return (
      <View style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
        <View style={styles.copy}>
          <Text style={[styles.title, { color: theme.text }]}>Install QuoteFlow</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Install QuoteFlow on your device for quick access.
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showInstructions ? 'Hide install instructions' : 'Show install instructions'}
          onPress={() => setShowInstructions((v) => !v)}
          style={({ pressed }) => [
            styles.button,
            styles.secondaryButton,
            { borderColor: theme.outline, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={[styles.secondaryButtonText, { color: theme.accent }]}>
            {showInstructions ? 'Hide steps' : 'How to install'}
          </Text>
        </Pressable>
        {showInstructions ? (
          <Text style={[styles.instructions, { color: theme.textSecondary }]}>
            In Safari, tap the Share button, then tap “Add to Home Screen”.
          </Text>
        ) : null}
      </View>
    );
  }

  // Manual fallback (desktop or Android before prompt is available).
  return (
    <View style={[styles.card, { borderColor: theme.outlineSoft, backgroundColor: theme.backgroundElement }]}>
      <View style={styles.row}>
        <View style={[styles.iconBadge, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
          <Text style={[styles.iconBadgeText, { color: theme.accent }]}>↓</Text>
        </View>
        <View style={styles.copy}>
          <Text style={[styles.title, { color: theme.text }]}>Install QuoteFlow</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Install QuoteFlow on your device for quick access.
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showInstructions ? 'Hide install instructions' : 'Show install instructions'}
          onPress={() => setShowInstructions((v) => !v)}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={styles.buttonText}>{showInstructions ? 'Hide steps' : 'Install app'}</Text>
        </Pressable>
      </View>
      {showInstructions ? (
        <Text style={[styles.instructions, { color: theme.textSecondary }]}>
          {isAndroid
            ? 'In Chrome, open the browser menu and tap “Install app” or “Add to Home screen”.'
            : 'In your browser menu, choose “Install app” or “Install QuoteFlow”. If you do not see it, make sure you are using a supported browser.'}
        </Text>
      ) : null}
    </View>
  );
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
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadgeText: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '700',
  },
  copy: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  instructions: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  button: {
    minHeight: 36,
    paddingHorizontal: Spacing.two,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  buttonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  secondaryButtonText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
});
