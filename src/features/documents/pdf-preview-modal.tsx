import { createElement } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';

type Theme = (typeof Colors)[keyof typeof Colors];

type Props = {
  visible: boolean;
  pdfUrl: string | null;
  title: string;
  filename: string;
  theme: Theme;
  busyAction: 'preview' | 'share' | 'save' | null;
  onClose: () => void;
  onShare: () => void;
  onSave: () => void;
};

export function PdfPreviewModal({
  visible,
  pdfUrl,
  title,
  filename,
  theme,
  busyAction,
  onClose,
  onShare,
  onSave,
}: Props) {
  if (!pdfUrl) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <View style={[styles.headerBar, { backgroundColor: theme.backgroundElement, borderBottomColor: theme.border }]}>
          <View style={styles.headerText}>
            <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
              {title}
            </Text>
            <Text style={[styles.headerSubtitle, { color: theme.textSecondary }]} numberOfLines={1}>
              {filename}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close preview">
            <Text style={[styles.closeLink, { color: theme.accent }]}>Close</Text>
          </Pressable>
        </View>

        <View style={styles.viewerWrap}>
          {Platform.OS === 'web' && visible
            ? createElement('iframe', {
                src: pdfUrl,
                title: filename || title,
                style: {
                  border: 0,
                  width: '100%',
                  height: '100%',
                  flex: 1,
                  backgroundColor: '#FFFFFF',
                },
              })
            : null}
        </View>

        <View style={[styles.footerBar, { backgroundColor: theme.backgroundElement, borderTopColor: theme.border }]}>
          <Pressable
            disabled={busyAction !== null}
            onPress={onShare}
            style={[
              styles.footerBtn,
              { borderColor: theme.accent, borderWidth: 1, opacity: busyAction ? 0.65 : 1 },
            ]}
          >
            <Text style={[styles.footerBtnOutlineText, { color: theme.accent }]}>
              {busyAction === 'share' ? 'Sharing…' : 'Share'}
            </Text>
          </Pressable>
          <Pressable
            disabled={busyAction !== null}
            onPress={onSave}
            style={[styles.footerBtn, { backgroundColor: theme.accent, opacity: busyAction ? 0.65 : 1 }]}
          >
            <Text style={styles.footerBtnPrimaryText}>
              {busyAction === 'save' ? 'Saving…' : 'Save PDF'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: '700' },
  headerSubtitle: { fontFamily: Fonts.mono, fontSize: 11, marginTop: 1 },
  closeLink: { fontFamily: Fonts.sans, fontSize: 15, fontWeight: '600' },
  viewerWrap: { flex: 1, minHeight: 0 },
  footerBar: {
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtnPrimaryText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },
  footerBtnOutlineText: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },
});
