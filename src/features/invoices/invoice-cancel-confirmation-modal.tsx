import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';
import type { InvoiceCancelConfirmationState } from './cancel-confirmation';

type Theme = (typeof Colors)[keyof typeof Colors];

type InvoiceCancelConfirmationModalProps = {
  invoiceNumber: string | null;
  theme: Theme;
  confirmation: InvoiceCancelConfirmationState;
  onCancel: () => void;
  onConfirm: () => void;
};

export function InvoiceCancelConfirmationModal({
  invoiceNumber,
  theme,
  confirmation,
  onCancel,
  onConfirm,
}: InvoiceCancelConfirmationModalProps) {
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
            Cancel invoice?
          </Text>
          <Text style={[styles.message, { color: theme.textSecondary }]}>
            {`${invoiceNumber ?? 'This invoice'} will be marked as cancelled. The invoice number and all historical details, totals and audit logs will be retained and never reused. Existing clients and quotations are not changed.`}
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
              accessibilityLabel="Go back without cancelling invoice"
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
                Go back
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Confirm invoice cancellation"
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
                {confirmation.submitting ? 'Cancelling...' : 'Cancel invoice'}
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
