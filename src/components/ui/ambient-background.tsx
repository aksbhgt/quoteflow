import { Platform, StyleSheet, View } from 'react-native';

import { Colors } from '@/constants/theme';

/** Two soft washes behind a screen. Web only: blur is costly on low-end Android. */
export function AmbientBackground() {
  if (Platform.OS !== 'web') return null;

  return (
    <View
      aria-hidden
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.clip]}>
      <View dataSet={{ qf: 'wash' }} style={[styles.wash, styles.top]} />
      <View dataSet={{ qf: 'wash' }} style={[styles.wash, styles.bottom]} />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  wash: { position: 'absolute', width: 340, height: 340, opacity: 0.16 },
  top: { top: -140, right: -80, backgroundColor: Colors.light.highlight },
  bottom: { bottom: -180, left: -120, backgroundColor: Colors.light.accent },
});
