import { useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';
import type { DocumentShareResult } from '@/features/documents/pdf-export';

type Theme = (typeof Colors)[keyof typeof Colors];

type Props = {
  sharePayload: DocumentShareResult | null;
  theme: Theme;
  onClose: () => void;
  onDownloadPdf: () => void;
};

export function ShareFallbackModal({
  sharePayload,
  theme,
  onClose,
  onDownloadPdf,
}: Props) {
  const [copied, setCopied] = useState(false);

  if (!sharePayload) return null;

  const encodedText = encodeURIComponent(sharePayload.text);
  const encodedSubject = encodeURIComponent(sharePayload.title);

  async function handleWhatsApp() {
    const url = `https://wa.me/?text=${encodedText}`;
    await Linking.openURL(url);
  }

  async function handleGmail() {
    const url = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodedSubject}&body=${encodedText}`;
    await Linking.openURL(url);
  }

  async function handleCopySummary() {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${sharePayload!.title}\n${sharePayload!.text}`);
        setCopied(true);
        globalThis.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  }

  return (
    <Modal
      visible={sharePayload !== null}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.dialog, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
          <Text style={[styles.title, { color: theme.text }]}>Share document</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {sharePayload.title}
          </Text>
          <Text style={[styles.note, { color: theme.muted }]}>
            Direct OS share sheet and Bluetooth file sharing are not supported in this browser. Download the PDF to attach it, or share the summary directly:
          </Text>

          <View style={styles.actions}>
            <Pressable
              onPress={() => void handleWhatsApp()}
              style={[styles.btn, { backgroundColor: '#16803C' }]}
            >
              <Text style={styles.btnPrimaryText}>Share via WhatsApp</Text>
            </Pressable>

            <Pressable
              onPress={() => void handleGmail()}
              style={[styles.btn, { backgroundColor: theme.accent }]}
            >
              <Text style={styles.btnPrimaryText}>Share via Gmail</Text>
            </Pressable>

            <Pressable
              onPress={onDownloadPdf}
              style={[styles.btn, { borderWidth: 1, borderColor: theme.accent }]}
            >
              <Text style={[styles.btnOutlineText, { color: theme.accent }]}>
                Download PDF ({sharePayload.filename})
              </Text>
            </Pressable>

            {typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function' ? (
              <Pressable
                onPress={() => void handleCopySummary()}
                style={[styles.btn, { borderWidth: 1, borderColor: theme.border }]}
              >
                <Text style={[styles.btnOutlineText, { color: theme.text }]}>
                  {copied ? 'Copied summary' : 'Copy summary text'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable onPress={onClose} style={styles.cancelBtn}>
              <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Close</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 14,
    padding: Spacing.four,
  },
  title: { fontFamily: Fonts.sans, fontSize: 19, fontWeight: '700', marginBottom: 4 },
  subtitle: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600', marginBottom: Spacing.two },
  note: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 18, marginBottom: Spacing.three },
  actions: { gap: Spacing.two },
  btn: {
    minHeight: 46,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  btnPrimaryText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },
  btnOutlineText: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },
  cancelBtn: { minHeight: 40, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.one },
  cancelText: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },
});
