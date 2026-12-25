/**
 * InvoiceItemForm
 *
 * Modal form for adding or editing a single invoice line item.
 * Shows a live GST breakdown as the user types.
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
import { calcItemTax, calcItemTaxableValue } from './gst-calculations';
import { PERMITTED_GST_RATES } from './types';
import type { InvoiceDocumentType, InvoiceItemFormData, SupplyTreatment } from './types';
import type { InvoiceItemErrors } from './validation';
import { formatINR } from '../quotations/formatting';

type Props = {
  initialValues?: InvoiceItemFormData;
  itemIndex: number;
  isInterState: boolean;
  documentType: InvoiceDocumentType;
  onSave: (data: InvoiceItemFormData) => void;
  onCancel: () => void;
};

const SUPPLY_TREATMENT_OPTIONS: { value: SupplyTreatment; label: string; description: string }[] = [
  { value: 'taxable', label: 'Taxable', description: 'GST applies at selected rate' },
  { value: 'exempt', label: 'Exempt', description: 'GST exempt — zero tax' },
  { value: 'non_gst', label: 'Non-GST', description: 'Outside GST scope entirely' },
];

const DEFAULT_VALUES: InvoiceItemFormData = {
  description: '',
  hsnSac: '',
  quantity: '',
  unitRate: '',
  discountPercent: '',
  supplyTreatment: 'taxable',
  gstRatePercent: '18',
};

export default function InvoiceItemForm({
  initialValues = DEFAULT_VALUES,
  itemIndex,
  isInterState,
  documentType,
  onSave,
  onCancel,
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [form, setForm] = useState<InvoiceItemFormData>(initialValues);
  const [errors, setErrors] = useState<InvoiceItemErrors>({});

  function update<K extends keyof InvoiceItemFormData>(
    field: K,
    value: InvoiceItemFormData[K]
  ) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  // ── Live GST preview ──────────────────────────────────────────────────────

  const livePreview = (() => {
    const qty = Number(form.quantity) || 0;
    const rate = Number(form.unitRate) || 0;
    const disc = Number(form.discountPercent) || 0;
    const gstRate = Number(form.gstRatePercent) || 0;
    const taxableValue = calcItemTaxableValue(qty, rate, disc);
    const { taxAmount, cgst, sgst, igst } = calcItemTax(
      taxableValue,
      gstRate,
      form.supplyTreatment,
      isInterState
    );
    return { taxableValue, taxAmount, cgst, sgst, igst, lineTotal: taxableValue + taxAmount };
  })();

  // ── Validation ────────────────────────────────────────────────────────────

  function validate(): boolean {
    const newErrors: InvoiceItemErrors = {};
    const ordinal = `Item ${itemIndex + 1}`;

    if (!form.description.trim()) {
      newErrors.description = `${ordinal}: Description is required.`;
    }

    const qty = Number(form.quantity);
    if (!form.quantity.trim()) {
      newErrors.quantity = `${ordinal}: Quantity is required.`;
    } else if (!Number.isFinite(qty) || qty <= 0) {
      newErrors.quantity = `${ordinal}: Enter a positive number.`;
    }

    const rate = Number(form.unitRate);
    if (!form.unitRate.trim()) {
      newErrors.unitRate = `${ordinal}: Unit rate is required.`;
    } else if (!Number.isFinite(rate) || rate < 0) {
      newErrors.unitRate = `${ordinal}: Enter a valid amount (0 or more).`;
    }

    if (form.discountPercent.trim()) {
      const disc = Number(form.discountPercent);
      if (!Number.isFinite(disc) || disc < 0 || disc > 100) {
        newErrors.discountPercent = `${ordinal}: Discount must be 0–100%.`;
      }
    }

    if (form.supplyTreatment === 'non_gst' && documentType === 'tax_invoice') {
      newErrors.supplyTreatment =
        'Non-GST supplies cannot appear on a Tax Invoice.';
    }

    if (form.supplyTreatment === 'taxable') {
      const gstRate = Number(form.gstRatePercent);
      if (!form.gstRatePercent.trim()) {
        newErrors.gstRatePercent = `${ordinal}: Select a GST rate.`;
      } else if (
        !Number.isFinite(gstRate) ||
        !(PERMITTED_GST_RATES as readonly number[]).includes(gstRate)
      ) {
        newErrors.gstRatePercent = `${ordinal}: Select a permitted GST rate.`;
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  function handleSave() {
    if (!validate()) return;
    onSave(form);
  }

  // ── Render helpers ────────────────────────────────────────────────────────

  const inputStyle = (hasError?: boolean) => [
    styles.input,
    {
      color: theme.text,
      backgroundColor: theme.backgroundElement,
      borderColor: hasError ? theme.accent : theme.border,
    },
  ];

  const showGSTRate = form.supplyTreatment === 'taxable';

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
          {/* Header */}
          <Text style={[styles.heading, { color: theme.text }]}>
            {initialValues.description ? 'Edit line item' : 'New line item'}
          </Text>
          <Text style={[styles.subheading, { color: theme.textSecondary }]}>
            {isInterState ? 'Inter-state supply — IGST applies' : 'Intra-state supply — CGST + SGST applies'}
          </Text>

          {/* Description */}
          <Field label="Description" required theme={theme}>
            <TextInput
              value={form.description}
              onChangeText={(v) => update('description', v)}
              placeholder="Product or service description"
              placeholderTextColor={theme.placeholder}
              autoCapitalize="sentences"
              style={inputStyle(!!errors.description)}
            />
            {errors.description ? (
              <ErrorText msg={errors.description} theme={theme} />
            ) : null}
          </Field>

          {/* HSN/SAC */}
          <Field label="HSN / SAC code" theme={theme} optional>
            <TextInput
              value={form.hsnSac}
              onChangeText={(v) => update('hsnSac', v)}
              placeholder="4–8 digit code (e.g. 9983)"
              placeholderTextColor={theme.placeholder}
              keyboardType="number-pad"
              maxLength={8}
              style={inputStyle(!!errors.hsnSac)}
            />
            {errors.hsnSac ? (
              <ErrorText msg={errors.hsnSac} theme={theme} />
            ) : null}
          </Field>

          {/* Quantity + Unit rate */}
          <View style={styles.row}>
            <View style={styles.rowHalf}>
              <Field label="Quantity" required theme={theme}>
                <TextInput
                  value={form.quantity}
                  onChangeText={(v) => update('quantity', v)}
                  placeholder="1"
                  placeholderTextColor={theme.placeholder}
                  keyboardType="decimal-pad"
                  style={inputStyle(!!errors.quantity)}
                />
                {errors.quantity ? (
                  <ErrorText msg={errors.quantity} theme={theme} />
                ) : null}
              </Field>
            </View>
            <View style={styles.rowHalf}>
              <Field label="Unit rate (₹)" required theme={theme}>
                <TextInput
                  value={form.unitRate}
                  onChangeText={(v) => update('unitRate', v)}
                  placeholder="0.00"
                  placeholderTextColor={theme.placeholder}
                  keyboardType="decimal-pad"
                  style={inputStyle(!!errors.unitRate)}
                />
                {errors.unitRate ? (
                  <ErrorText msg={errors.unitRate} theme={theme} />
                ) : null}
              </Field>
            </View>
          </View>

          {/* Discount */}
          <Field label="Discount %" theme={theme} optional>
            <TextInput
              value={form.discountPercent}
              onChangeText={(v) => update('discountPercent', v)}
              placeholder="0"
              placeholderTextColor={theme.placeholder}
              keyboardType="decimal-pad"
              style={inputStyle(!!errors.discountPercent)}
            />
            {errors.discountPercent ? (
              <ErrorText msg={errors.discountPercent} theme={theme} />
            ) : null}
          </Field>

          {/* Supply treatment */}
          <Field label="Supply treatment" required theme={theme}>
            <View style={styles.chipRow}>
              {SUPPLY_TREATMENT_OPTIONS.map((opt) => {
                const isSelected = form.supplyTreatment === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      update('supplyTreatment', opt.value);
                      // Auto-clear GST rate for non-taxable
                      if (opt.value !== 'taxable') {
                        update('gstRatePercent', '0');
                      } else if (form.gstRatePercent === '0') {
                        update('gstRatePercent', '18');
                      }
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected ? theme.accent : theme.backgroundElement,
                        borderColor: isSelected ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipLabel, { color: isSelected ? '#FFF' : theme.text }]}>
                      {opt.label}
                    </Text>
                    <Text style={[styles.chipDesc, { color: isSelected ? '#FFE0D6' : theme.muted }]}>
                      {opt.description}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {errors.supplyTreatment ? (
              <ErrorText msg={errors.supplyTreatment} theme={theme} />
            ) : null}
          </Field>

          {/* GST rate — only shown for taxable */}
          {showGSTRate ? (
            <Field label="GST rate" required theme={theme}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.rateScroll}
              >
                {PERMITTED_GST_RATES.map((r) => {
                  const isSelected = form.gstRatePercent === String(r);
                  return (
                    <Pressable
                      key={r}
                      onPress={() => update('gstRatePercent', String(r))}
                      style={[
                        styles.rateChip,
                        {
                          backgroundColor: isSelected ? theme.accent : theme.backgroundElement,
                          borderColor: isSelected ? theme.accent : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.rateChipText,
                          { color: isSelected ? '#FFF' : theme.text },
                        ]}
                      >
                        {r}%
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              {errors.gstRatePercent ? (
                <ErrorText msg={errors.gstRatePercent} theme={theme} />
              ) : null}
            </Field>
          ) : null}

          {/* Live tax breakdown */}
          {(Number(form.quantity) > 0 && Number(form.unitRate) >= 0) ? (
            <View
              style={[
                styles.previewCard,
                { backgroundColor: theme.backgroundElement, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.previewTitle, { color: theme.textSecondary }]}>
                TAX BREAKDOWN PREVIEW
              </Text>
              <PreviewRow label="Taxable value" value={formatINR(livePreview.taxableValue)} theme={theme} />
              {form.supplyTreatment === 'taxable' ? (
                isInterState ? (
                  <PreviewRow
                    label={`IGST (${form.gstRatePercent || 0}%)`}
                    value={formatINR(livePreview.igst)}
                    theme={theme}
                  />
                ) : (
                  <>
                    <PreviewRow
                      label={`CGST (${(Number(form.gstRatePercent) || 0) / 2}%)`}
                      value={formatINR(livePreview.cgst)}
                      theme={theme}
                    />
                    <PreviewRow
                      label={`SGST (${(Number(form.gstRatePercent) || 0) / 2}%)`}
                      value={formatINR(livePreview.sgst)}
                      theme={theme}
                    />
                  </>
                )
              ) : (
                <PreviewRow label="Tax" value="Nil" theme={theme} muted />
              )}
              <View style={[styles.previewDivider, { backgroundColor: theme.border }]} />
              <PreviewRow
                label="Line total"
                value={formatINR(livePreview.lineTotal)}
                theme={theme}
                bold
              />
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
              <Text style={styles.saveText}>
                {initialValues.description ? 'Update item' : 'Add item'}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Field({
  label,
  required,
  optional,
  children,
  theme,
}: {
  label: string;
  required?: boolean;
  optional?: boolean;
  children: React.ReactNode;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: theme.text }]}>
        {label}
        {optional ? (
          <Text style={[styles.optionalTag, { color: theme.muted }]}> (optional)</Text>
        ) : null}
        {required ? (
          <Text style={{ color: theme.accent }}> *</Text>
        ) : null}
      </Text>
      {children}
    </View>
  );
}

function ErrorText({
  msg,
  theme,
}: {
  msg: string;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <Text style={[styles.errorText, { color: theme.accent }]}>{msg}</Text>
  );
}

function PreviewRow({
  label,
  value,
  theme,
  bold,
  muted,
}: {
  label: string;
  value: string;
  theme: (typeof Colors)[keyof typeof Colors];
  bold?: boolean;
  muted?: boolean;
}) {
  const labelColor = muted ? theme.muted : theme.text;
  const valueColor = muted ? theme.muted : theme.money;
  return (
    <View style={styles.previewRow}>
      <Text style={[styles.previewLabel, { color: labelColor }, bold && styles.bold]}>{label}</Text>
      <Text style={[styles.previewValue, { color: valueColor }, bold && styles.bold]}>{value}</Text>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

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
    marginBottom: Spacing.one,
  },
  subheading: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    marginBottom: Spacing.four,
  },
  field: {
    marginBottom: Spacing.three,
  },
  fieldLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  optionalTag: {
    fontWeight: '400',
    fontSize: 12,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: 15,
  },
  errorText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  rowHalf: {
    flex: 1,
  },
  chipRow: {
    gap: Spacing.two,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  chipLabel: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  chipDesc: {
    fontFamily: Fonts.sans,
    fontSize: 12,
  },
  rateScroll: {
    gap: Spacing.two,
    paddingRight: Spacing.two,
  },
  rateChip: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    minWidth: 52,
    alignItems: 'center',
  },
  rateChipText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.three,
    marginBottom: Spacing.three,
  },
  previewTitle: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: Spacing.two,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: Spacing.one,
  },
  previewLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  previewValue: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  previewDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
  },
  bold: {
    fontWeight: '700',
    fontSize: 14,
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
