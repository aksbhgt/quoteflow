/**
 * QuotationLineItemForm
 *
 * Modal-style form for adding or editing a single line item.
 * Shows a live-calculated total as the user types.
 */

import { useState } from 'react';
import {
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useColorScheme,
} from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';
import { calcItemTotal } from './calculations';
import { formatINR } from './formatting';
import type { QuotationItemFormData } from './types';
import type { QuotationItemErrors } from './validation';
import { validateQuotationItem } from './validation';

type Props = {
  initialValues?: QuotationItemFormData;
  /** 0-based index used for validation error messages. */
  itemIndex: number;
  onSave: (data: QuotationItemFormData) => void;
  onCancel: () => void;
};

const emptyItem: QuotationItemFormData = {
  description: '',
  quantity: '',
  unitRate: '',
  discountPercent: '',
};

export default function QuotationLineItemForm({
  initialValues = emptyItem,
  itemIndex,
  onSave,
  onCancel,
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [form, setForm] = useState<QuotationItemFormData>(initialValues);
  const [errors, setErrors] = useState<QuotationItemErrors>({});

  function update(field: keyof QuotationItemFormData, value: string) {
    setForm((prev: QuotationItemFormData) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev: QuotationItemErrors) => ({ ...prev, [field]: undefined }));
    }
  }

  function handleSave() {
    const validationErrors = validateQuotationItem(form, itemIndex);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;
    onSave(form);
  }

  // Live preview — only shown when both quantity and unit rate are parseable.
  const liveTotal = (() => {
    const qty = Number(form.quantity);
    const rate = Number(form.unitRate);
    const disc = form.discountPercent.trim() ? Number(form.discountPercent) : 0;
    if (
      Number.isFinite(qty) &&
      Number.isFinite(rate) &&
      Number.isFinite(disc) &&
      qty > 0 &&
      rate >= 0 &&
      disc >= 0 &&
      disc <= 100
    ) {
      return calcItemTotal(qty, rate, disc);
    }
    return null;
  })();

  const inputStyle = (field: keyof QuotationItemFormData) => [
    styles.input,
    {
      color: theme.text,
      backgroundColor: theme.backgroundElement,
      borderColor: (errors as Record<keyof QuotationItemFormData, string | undefined>)[field]
        ? theme.accent
        : theme.border,
    },
  ];

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.container}>
          <Text style={[styles.heading, { color: theme.text }]}>
            {initialValues === emptyItem ? 'Add item' : 'Edit item'}
          </Text>

          {/* Description */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: theme.text }]}>
              Description <Text style={{ color: theme.accent }}>*</Text>
            </Text>
            <TextInput
              value={form.description}
              onChangeText={(v) => update('description', v)}
              placeholder="What is this for?"
              placeholderTextColor={theme.placeholder}
              autoCapitalize="sentences"
              multiline
              textAlignVertical="top"
              style={[inputStyle('description'), styles.multilineInput]}
            />
            {errors.description ? (
              <Text style={[styles.error, { color: theme.accent }]}>
                {errors.description}
              </Text>
            ) : null}
          </View>

          {/* Quantity and Unit Rate on the same row */}
          <View style={styles.row}>
            <View style={[styles.field, styles.flex]}>
              <Text style={[styles.label, { color: theme.text }]}>
                Qty <Text style={{ color: theme.accent }}>*</Text>
              </Text>
              <TextInput
                value={form.quantity}
                onChangeText={(v) => update('quantity', v)}
                placeholder="1"
                placeholderTextColor={theme.placeholder}
                keyboardType="decimal-pad"
                style={inputStyle('quantity')}
              />
              {errors.quantity ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.quantity}
                </Text>
              ) : null}
            </View>

            <View style={[styles.field, styles.flex]}>
              <Text style={[styles.label, { color: theme.text }]}>
                Unit rate (₹) <Text style={{ color: theme.accent }}>*</Text>
              </Text>
              <TextInput
                value={form.unitRate}
                onChangeText={(v) => update('unitRate', v)}
                placeholder="0.00"
                placeholderTextColor={theme.placeholder}
                keyboardType="decimal-pad"
                style={inputStyle('unitRate')}
              />
              {errors.unitRate ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.unitRate}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Discount */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: theme.text }]}>
              Discount % <Text style={[styles.optional, { color: theme.muted }]}>(Optional)</Text>
            </Text>
            <TextInput
              value={form.discountPercent}
              onChangeText={(v) => update('discountPercent', v)}
              placeholder="0"
              placeholderTextColor={theme.placeholder}
              keyboardType="decimal-pad"
              style={inputStyle('discountPercent')}
            />
            {errors.discountPercent ? (
              <Text style={[styles.error, { color: theme.accent }]}>
                {errors.discountPercent}
              </Text>
            ) : null}
          </View>

          {/* Live total preview */}
          {liveTotal !== null ? (
            <View
              style={[
                styles.previewRow,
                {
                  backgroundColor: theme.backgroundSelected,
                  borderColor: theme.border,
                },
              ]}
            >
              <Text style={[styles.previewLabel, { color: theme.textSecondary }]}>
                Item total
              </Text>
              <Text style={[styles.previewAmount, { color: theme.money }]}>
                {formatINR(liveTotal)}
              </Text>
            </View>
          ) : null}

          {/* Actions */}
          <View style={styles.actions}>
            <Pressable
              onPress={onCancel}
              style={[styles.btn, styles.cancelBtn, { borderColor: theme.outline, backgroundColor: theme.backgroundElement }]}
            >
              <Text style={[styles.cancelText, { color: theme.accent }]}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={handleSave}
              style={[styles.btn, { backgroundColor: theme.accent }]}
            >
              <Text style={styles.saveText}>Save item</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  container: {
    padding: Spacing.three,
    paddingBottom: Spacing.six,
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: Spacing.four,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  field: {
    marginBottom: Spacing.three,
  },
  label: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  optional: {
    fontWeight: '400',
    fontSize: 12,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: 15,
    borderRadius: 14,
  },
  multilineInput: {
    minHeight: 80,
    paddingTop: Spacing.two + 4,
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.one,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    marginBottom: Spacing.three,
  },
  previewLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  previewAmount: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  btn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 14,
  },
  cancelText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  saveText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
});
