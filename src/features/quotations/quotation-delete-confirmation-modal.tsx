import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';
import type { QuotationDeleteConfirmationState } from './delete-confirmation';

type Theme = (typeof Colors)[keyof typeof Colors];

type QuotationDeleteConfirmationModalProps = {
  quotationNumber: string;
  theme: Theme;
  confirmation: QuotationDeleteConfirmationState;
  onCancel: () => void;
  onConfirm: () => void;
};

export function QuotationDeleteConfirmationModal({
  quotationNumber,
  theme,
  confirmation,
  onCancel,
  onConfirm,
}: QuotationDeleteConfirmationModalProps) {
  return (
    <Modal
      visible={confirmation.visible}
      animationType="fade"
      transparent
      onRequestClose={() => {
        if (!confirmation.submitting) onCancel();
      }}
    >
      <View
        accessibilityViewIsModal
        importantForAccessibility="yes"
        style={styles.overlay}
      >
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: theme.text }]}
          >
            Delete draft quotation?
          </Text>
          <Text style={[styles.message, { color: theme.textSecondary }]}>
            {`${quotationNumber} will be permanently deleted. This action cannot be undone. Existing invoices are not affected.`}
          </Text>
          {confirmation.error ? (
            <Text
              accessibilityRole="alert"
              style={[styles.error, { color: theme.accent }]}
            >
              {confirmation.error}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel quotation deletion"
              disabled={confirmation.submitting}
              onPress={onCancel}
              style={[
                styles.button,
                {
                  borderColor: theme.outline,
                  backgroundColor: theme.backgroundElement,
                  opacity: confirmation.submitting ? 0.6 : 1,
                },
              ]}
            >
              <Text style={[styles.cancelText, { color: theme.accent }]}>
                Cancel
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Confirm quotation deletion"
              disabled={confirmation.submitting}
              onPress={onConfirm}
              style={[
                styles.button,
                {
                  backgroundColor: '#B85C5C',
                  opacity: confirmation.submitting ? 0.7 : 1,
                },
              ]}
            >
              <Text style={styles.confirmText}>
                {confirmation.submitting ? 'Deleting...' : 'Delete'}
              </Text>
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
    maxWidth: 440,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.four,
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: Spacing.two,
  },
  message: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 21,
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
    marginTop: Spacing.three,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  button: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  confirmText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
});
