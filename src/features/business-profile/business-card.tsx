import { useRef, type ComponentRef } from 'react';
import { Platform, StyleSheet, Text, View, type PointerEvent } from 'react-native';

import { useReducedMotion } from '@/components/ui/motion';
import { Colors, Fonts, Spacing } from '@/constants/theme';

type Props = {
  businessName: string;
  ownerName: string;
  registration: string;
  gstin: string | null;
  state: string;
  address?: string;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
};

/** Business-card summary of the saved profile. Everything is visible without hover. */
export function BusinessCard({ businessName, ownerName, registration, gstin, state }: Props) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();

  function tilt(event: PointerEvent) {
    if (Platform.OS !== 'web' || reduced || event.nativeEvent.pointerType === 'touch') return;
    const node = ref.current as unknown as HTMLElement | null;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const x = (event.nativeEvent.clientX - rect.left) / rect.width;
    const y = (event.nativeEvent.clientY - rect.top) / rect.height;
    node.style.setProperty('--mx', `${x * 100}%`);
    node.style.setProperty('--my', `${y * 100}%`);
    node.style.transform = `perspective(900px) rotateY(${(x - 0.5) * 8}deg) rotateX(${(0.5 - y) * 8}deg)`;
  }

  function reset() {
    if (Platform.OS !== 'web') return;
    const node = ref.current as unknown as HTMLElement | null;
    if (node) node.style.transform = '';
  }

  return (
    <View
      ref={ref}
      dataSet={{ qf: 'bizcard' }}
      onPointerMove={tilt}
      onPointerLeave={reset}
      style={styles.card}>
      <View dataSet={{ qf: 'sheen' }} pointerEvents="none" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.ringLarge} />
      <View pointerEvents="none" style={styles.ringSmall} />

      <View>
        <Text style={styles.business} numberOfLines={2}>
          {businessName}
        </Text>
        <Text style={styles.owner} numberOfLines={1}>
          {ownerName}
        </Text>
      </View>

      <View>
        <Text style={styles.caption}>GSTIN</Text>
        <Text style={styles.gstin} numberOfLines={1} adjustsFontSizeToFit>
          {gstin || 'Not provided'}
        </Text>
      </View>

      <View style={styles.footer}>
        <Text style={styles.meta}>{registration}</Text>
        <Text style={[styles.meta, styles.state]} numberOfLines={1}>
          {state}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 420,
    minHeight: 220,
    aspectRatio: 1.586,
    alignSelf: 'center',
    overflow: 'hidden',
    justifyContent: 'space-between',
    padding: Spacing.four,
    marginBottom: Spacing.four,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: Colors.light.accent,
    boxShadow: '0px 18px 40px rgba(0,75,64,0.28)',
  },
  ringLarge: {
    position: 'absolute',
    right: -70,
    top: -80,
    width: 230,
    height: 230,
    borderRadius: 115,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  ringSmall: {
    position: 'absolute',
    right: -20,
    top: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  business: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 22, fontWeight: '700' },
  owner: { color: '#FFFFFF', opacity: 0.9, fontFamily: Fonts.sans, fontSize: 13, marginTop: 18 },
  caption: {
    color: '#FFFFFF',
    opacity: 0.75,
    fontFamily: Fonts.sans,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 1.4,
  },
  gstin: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
  footer: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three },
  meta: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 12, fontWeight: '600' },
  state: { flexShrink: 1, textAlign: 'right' },
});
