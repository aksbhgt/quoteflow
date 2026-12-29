import type { ReactNode } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';
import type { FinalizationConfirmationState } from '@/features/invoices/finalization-confirmation';
import type { InvoiceCancelConfirmationState } from '@/features/invoices/cancel-confirmation';

type Theme = (typeof Colors)[keyof typeof Colors];

export type InvoiceDeleteConfirmationState = {
  visible: boolean;
  submitting: boolean;
  error: string | null;
};

type InvoiceScreenLayoutProps = {
  children: ReactNode;
  style: StyleProp<ViewStyle>;
  theme: Theme;
  finalizationConfirmation: FinalizationConfirmationState;
  saving: boolean;
  onCancelFinalization: () => void;
  onConfirmFinalization: () => void;
  deleteConfirmation?: InvoiceDeleteConfirmationState;
  deleteTitle?: string;
  deleteMessage?: string;
  deleteConfirmLabel?: string;
  onCancelDelete?: () => void;
  onConfirmDelete?: () => void;
  cancelConfirmation?: InvoiceCancelConfirmationState;
  cancelInvoiceNumber?: string | null;
  onCancelCancel?: () => void;
  onConfirmCancel?: () => void;
};

export function InvoiceScreenLayout({
  children,
  style,
  theme,
  finalizationConfirmation,
  saving,
  onCancelFinalization,
  onConfirmFinalization,
  deleteConfirmation,
  deleteTitle = 'Delete invoice?',
  deleteMessage = 'This invoice will be permanently deleted. This action cannot be undone.',
  deleteConfirmLabel = 'Delete',
  onCancelDelete,
  onConfirmDelete,
  cancelConfirmation,
  cancelInvoiceNumber = null,
  onCancelCancel,
  onConfirmCancel,
}: InvoiceScreenLayoutProps) {
  return (
    <View style={style}>
      {children}
      <Modal
        visible={finalizationConfirmation.visible}
        animationType="fade"
        transparent
        onRequestClose={onCancelFinalization}
      >
        <View
          accessibilityViewIsModal
          importantForAccessibility="yes"
          style={styles.finalizationOverlay}
        >
          <View
            style={[
              styles.finalizationDialog,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
            ]}
          >
            <Text
              accessibilityRole="header"
              style={[styles.finalizationTitle, { color: theme.text }]}
            >
              Finalize invoice?
            </Text>
            <Text style={[styles.finalizationMessage, { color: theme.textSecondary }]}>
              A unique, sequential invoice number will be assigned. Once finalized, the invoice becomes immutable and cannot be edited or deleted.
            </Text>
            <Text style={[styles.finalizationWarning, { color: theme.accent }]}>
              Review all line items, GST rates, and business details before finalizing. Consult a qualified tax professional for statutory compliance.
            </Text>
            {finalizationConfirmation.error ? (
              <Text
                accessibilityRole="alert"
                style={[styles.finalizationError, { color: theme.accent }]}
              >
                {finalizationConfirmation.error}
              </Text>
            ) : null}
            <View style={styles.finalizationActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel invoice finalization"
                disabled={saving || finalizationConfirmation.submitting}
                onPress={onCancelFinalization}
                style={[
                  styles.finalizationButton,
                  { borderColor: theme.outline, backgroundColor: theme.backgroundElement, opacity: saving ? 0.6 : 1 },
                ]}
              >
                <Text style={[styles.finalizationCancelText, { color: theme.accent }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm invoice finalization"
                disabled={saving || finalizationConfirmation.submitting}
                onPress={onConfirmFinalization}
                style={[
                  styles.finalizationButton,
                  { backgroundColor: theme.success, opacity: saving ? 0.7 : 1 },
                ]}
              >
                <Text style={styles.finalizationConfirmText}>
                  {saving ? 'Finalizing...' : 'Finalize'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={deleteConfirmation?.visible ?? false}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!deleteConfirmation?.submitting) onCancelDelete?.();
        }}
      >
        <View accessibilityViewIsModal importantForAccessibility="yes" style={styles.finalizationOverlay}>
          <View style={[styles.finalizationDialog, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <Text accessibilityRole="header" style={[styles.finalizationTitle, { color: theme.text }]}>
              {deleteTitle}
            </Text>
            <Text style={[styles.finalizationMessage, { color: theme.textSecondary }]}>
              {deleteMessage}
            </Text>
            {deleteConfirmation?.error ? (
              <Text accessibilityRole="alert" style={[styles.finalizationError, { color: theme.accent }]}>
                {deleteConfirmation.error}
              </Text>
            ) : null}
            <View style={styles.finalizationActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel invoice deletion"
                disabled={deleteConfirmation?.submitting}
                onPress={onCancelDelete}
                style={[styles.finalizationButton, { borderColor: theme.outline, backgroundColor: theme.backgroundElement, opacity: deleteConfirmation?.submitting ? 0.6 : 1 }]}
              >
                <Text style={[styles.finalizationCancelText, { color: theme.accent }]}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm invoice deletion"
                disabled={deleteConfirmation?.submitting}
                onPress={onConfirmDelete}
                style={[styles.finalizationButton, { backgroundColor: '#B85C5C', opacity: deleteConfirmation?.submitting ? 0.7 : 1 }]}
              >
                <Text style={styles.finalizationConfirmText}>
                  {deleteConfirmation?.submitting ? 'Deleting...' : deleteConfirmLabel}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={cancelConfirmation?.visible ?? false}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!cancelConfirmation?.submitting) onCancelCancel?.();
        }}
      >
        <View accessibilityViewIsModal importantForAccessibility="yes" style={styles.finalizationOverlay}>
          <View style={[styles.finalizationDialog, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <Text accessibilityRole="header" style={[styles.finalizationTitle, { color: theme.text }]}>
              Cancel invoice?
            </Text>
            <Text style={[styles.finalizationMessage, { color: theme.textSecondary }]}>
              {`${cancelInvoiceNumber ?? 'This invoice'} will be marked as cancelled. The invoice number and all historical details, totals and audit logs will be retained and never reused. Existing clients and quotations are not changed.`}
            </Text>
            {cancelConfirmation?.error ? (
              <Text accessibilityRole="alert" style={[styles.finalizationError, { color: theme.accent }]}>
                {cancelConfirmation.error}
              </Text>
            ) : null}
            <View style={styles.finalizationActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go back without cancelling invoice"
                disabled={cancelConfirmation?.submitting}
                onPress={onCancelCancel}
                style={[styles.finalizationButton, { borderColor: theme.outline, backgroundColor: theme.backgroundElement, opacity: cancelConfirmation?.submitting ? 0.6 : 1 }]}
              >
                <Text style={[styles.finalizationCancelText, { color: theme.accent }]}>Go back</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm invoice cancellation"
                disabled={cancelConfirmation?.submitting}
                onPress={onConfirmCancel}
                style={[styles.finalizationButton, { backgroundColor: '#B85C5C', opacity: cancelConfirmation?.submitting ? 0.7 : 1 }]}
              >
                <Text style={styles.finalizationConfirmText}>
                  {cancelConfirmation?.submitting ? 'Cancelling...' : 'Cancel invoice'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  finalizationOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  finalizationDialog: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.four,
  },
  finalizationTitle: {
    fontFamily: Fonts.sans,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: Spacing.two,
  },
  finalizationMessage: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 21,
  },
  finalizationWarning: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
    marginTop: Spacing.three,
  },
  finalizationError: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
    marginTop: Spacing.three,
  },
  finalizationActions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  finalizationButton: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finalizationCancelText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  finalizationConfirmText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },
});
