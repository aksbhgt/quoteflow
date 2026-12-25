/**
 * InvoiceForm
 *
 * Full-screen form for creating or editing a draft invoice.
 * Handles document type selection, place of supply, client, line items,
 * notes/terms, and shows a live GST tax breakdown.
 */

import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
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
import type { Client } from '@/features/clients/types';
import { formatINR } from '../quotations/formatting';
import { calcLiveInvoiceSummary, determineIsInterState } from './gst-calculations';
import InvoiceItemForm from './invoice-item-form';
import type {
  GSTRegistrationStatus,
  InvoiceDocumentType,
  InvoiceFormData,
  InvoiceItemFormData,
  SupplierSnapshot,
} from './types';
import { INDIA_STATE_CODES } from './types';
import type { InvoiceFormErrors } from './validation';
import {
  isInvoiceFormValid,
  MAX_NOTES_LENGTH,
  MAX_TERMS_LENGTH,
  permittedDocumentTypes,
  validateInvoiceContext,
  validateInvoiceForm,
} from './validation';

type Props = {
  initialValues?: InvoiceFormData;
  clients: Client[];
  supplierSnapshot: SupplierSnapshot;
  registrationStatus: GSTRegistrationStatus;
  onSubmit: (data: InvoiceFormData) => void;
  onCancel: () => void;
  submitLabel?: string;
};

const DOC_TYPE_LABELS: Record<InvoiceDocumentType, string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
};

const DOC_TYPE_DESC: Record<InvoiceDocumentType, string> = {
  tax_invoice: 'For taxable supplies by registered dealer',
  bill_of_supply: 'For exempt supplies or composition dealer',
  non_gst_invoice: 'For unregistered or non-GST supplies',
};

function emptyForm(
  registrationStatus: GSTRegistrationStatus
): InvoiceFormData {
  const permitted = permittedDocumentTypes(registrationStatus);
  return {
    documentType: permitted[0],
    clientId: '',
    placeOfSupply: '',
    items: [],
    notes: '',
    terms: '',
  };
}

export default function InvoiceForm({
  initialValues,
  clients,
  supplierSnapshot,
  registrationStatus,
  onSubmit,
  onCancel,
  submitLabel = 'Save invoice',
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [form, setForm] = useState<InvoiceFormData>(
    initialValues ?? emptyForm(registrationStatus)
  );
  const [errors, setErrors] = useState<InvoiceFormErrors>({});

  // Item modal state
  const [itemModalVisible, setItemModalVisible] = useState(false);
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);

  // State picker modal
  const [statePickerVisible, setStatePickerVisible] = useState(false);

  function updateField<K extends keyof InvoiceFormData>(
    field: K,
    value: InvoiceFormData[K]
  ) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  // ── Derived values ──────────────────────────────────────────────────────

  const contextErrors = validateInvoiceContext(
    supplierSnapshot,
    form.placeOfSupply,
    registrationStatus
  );
  const canClassifySupply =
    !contextErrors.supplier && !contextErrors.placeOfSupply;
  const isInterState = canClassifySupply
    ? determineIsInterState(supplierSnapshot.stateCode, form.placeOfSupply)
    : false;

  const permittedTypes = permittedDocumentTypes(registrationStatus);

  const liveSummary =
    form.items.length > 0 && canClassifySupply
      ? calcLiveInvoiceSummary(form.items, isInterState)
      : null;

  const selectedClient = clients.find((c) => c.id === form.clientId);
  const selectedStateName =
    INDIA_STATE_CODES.find((s) => s.code === form.placeOfSupply)?.name ?? null;

  // ── Item management ─────────────────────────────────────────────────────

  function openAddItem() {
    setEditingItemIndex(null);
    setItemModalVisible(true);
  }

  function openEditItem(index: number) {
    setEditingItemIndex(index);
    setItemModalVisible(true);
  }

  function handleItemSave(itemData: InvoiceItemFormData) {
    setForm((prev) => {
      const items = [...prev.items];
      if (editingItemIndex !== null) {
        items[editingItemIndex] = itemData;
      } else {
        items.push(itemData);
      }
      return { ...prev, items };
    });
    if (errors.itemList) {
      setErrors((prev) => ({ ...prev, itemList: undefined }));
    }
    setItemModalVisible(false);
  }

  function handleItemDelete(index: number) {
    Alert.alert('Remove item?', 'This line item will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          setForm((prev) => ({
            ...prev,
            items: prev.items.filter((_, i) => i !== index),
          })),
      },
    ]);
  }

  // ── Submit ──────────────────────────────────────────────────────────────

  function handleSubmit() {
    const validationErrors = validateInvoiceForm(
      form,
      registrationStatus,
      supplierSnapshot
    );
    setErrors(validationErrors);
    if (!isInvoiceFormValid(validationErrors)) return;
    onSubmit(form);
  }

  // ── Render helpers ──────────────────────────────────────────────────────

  const inputStyle = (hasError?: boolean) => [
    styles.input,
    {
      color: theme.text,
      backgroundColor: theme.backgroundElement,
      borderColor: hasError ? theme.accent : theme.border,
    },
  ];

  const isEditing = submitLabel.toLowerCase().includes('update');

  return (
    <>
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
              {isEditing ? 'Edit invoice' : 'New invoice'}
            </Text>
            <Text style={[styles.subheading, { color: theme.textSecondary }]}>
              Select document type, add line items, then review the tax breakdown.
            </Text>
            {registrationStatus === 'composition' ? (
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                Composition levy is not calculated. Taxable items cannot be saved or finalized as composition invoices.
              </Text>
            ) : null}
            {errors.supplier ? (
              <Text style={[styles.error, { color: theme.accent }]}>
                {errors.supplier}
              </Text>
            ) : null}
            <Section title="Supplier from business profile" theme={theme}>
              <Text style={[styles.fieldLabel, { color: theme.text }]}>
                {supplierSnapshot.businessName || supplierSnapshot.name}
              </Text>
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                {supplierSnapshot.name}
                {supplierSnapshot.address ? ` · ${supplierSnapshot.address}` : ''}
                {supplierSnapshot.gstin
                  ? ` · GSTIN ${supplierSnapshot.gstin}`
                  : ''}
              </Text>
            </Section>

            {/* ── Document type ──────────────────────────────────────── */}
            <Section title="Document type" theme={theme}>
              {errors.documentType ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.documentType}
                </Text>
              ) : null}
              <View style={styles.docTypeList}>
                {permittedTypes.map((dt) => {
                  const isSelected = form.documentType === dt;
                  return (
                    <Pressable
                      key={dt}
                      onPress={() => updateField('documentType', dt)}
                      style={[
                        styles.docTypeCard,
                        {
                          backgroundColor: isSelected
                            ? theme.backgroundSelected
                            : theme.backgroundElement,
                          borderColor: isSelected ? theme.accent : theme.border,
                        },
                      ]}
                    >
                      <View style={styles.docTypeRow}>
                        <View
                          style={[
                            styles.radio,
                            {
                              borderColor: isSelected ? theme.accent : theme.border,
                              backgroundColor: isSelected ? theme.accent : 'transparent',
                            },
                          ]}
                        />
                        <View style={styles.docTypeText}>
                          <Text style={[styles.docTypeLabel, { color: theme.text }]}>
                            {DOC_TYPE_LABELS[dt]}
                          </Text>
                          <Text style={[styles.docTypeDesc, { color: theme.textSecondary }]}>
                            {DOC_TYPE_DESC[dt]}
                          </Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </Section>

            {/* ── Place of supply ────────────────────────────────────── */}
            <Section title="Place of supply" theme={theme}>
              <Pressable
                onPress={() => setStatePickerVisible(true)}
                style={[
                  styles.statePicker,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: errors.placeOfSupply ? theme.accent : theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statePickerText,
                    {
                      color: form.placeOfSupply ? theme.text : theme.placeholder,
                    },
                  ]}
                >
                  {form.placeOfSupply
                    ? `${form.placeOfSupply} — ${selectedStateName ?? 'Unknown'}`
                    : 'Select state / UT…'}
                </Text>
                <Text style={[styles.statePickerChevron, { color: theme.muted }]}>▾</Text>
              </Pressable>
              {form.placeOfSupply ? (
                <Text style={[styles.interStateHint, { color: theme.textSecondary }]}>
                  {isInterState
                    ? '⟷ Inter-state supply — IGST will apply'
                    : '⟶ Intra-state supply — CGST + SGST will apply'}
                </Text>
              ) : null}
              {errors.placeOfSupply ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.placeOfSupply}
                </Text>
              ) : null}
            </Section>

            {/* ── Client ─────────────────────────────────────────────── */}
            <Section title="Client" theme={theme}>
              {clients.length === 0 ? (
                <Text style={[styles.hint, { color: theme.muted }]}>
                  No clients saved yet. You can still save this invoice without one.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.clientScrollContent}
                >
                  <Pressable
                    onPress={() => updateField('clientId', '')}
                    style={[
                      styles.clientChip,
                      {
                        backgroundColor:
                          form.clientId === '' ? theme.accent : theme.backgroundElement,
                        borderColor:
                          form.clientId === '' ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: form.clientId === '' ? '#FFF' : theme.textSecondary },
                      ]}
                    >
                      No client
                    </Text>
                  </Pressable>
                  {clients.map((client) => (
                    <Pressable
                      key={client.id}
                      onPress={() => updateField('clientId', client.id)}
                      style={[
                        styles.clientChip,
                        {
                          backgroundColor:
                            form.clientId === client.id
                              ? theme.accent
                              : theme.backgroundElement,
                          borderColor:
                            form.clientId === client.id ? theme.accent : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: form.clientId === client.id ? '#FFF' : theme.text },
                        ]}
                        numberOfLines={1}
                      >
                        {client.businessName ?? client.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
              {selectedClient ? (
                <View
                  style={[
                    styles.clientCard,
                    {
                      backgroundColor: theme.backgroundSelected,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <Text style={[styles.clientName, { color: theme.text }]}>
                    {selectedClient.name}
                  </Text>
                  {selectedClient.businessName ? (
                    <Text style={[styles.clientMeta, { color: theme.textSecondary }]}>
                      {selectedClient.businessName}
                    </Text>
                  ) : null}
                  {selectedClient.gstin ? (
                    <Text style={[styles.clientMeta, { color: theme.textSecondary }]}>
                      GSTIN: {selectedClient.gstin}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </Section>

            {/* ── Line items ──────────────────────────────────────────── */}
            <Section title="Line items" theme={theme}>
              {errors.itemList ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.itemList}
                </Text>
              ) : null}

              {form.items.length > 0 ? (
                <View style={styles.itemList}>
                  {form.items.map((item, index) => {
                    const hasError =
                      errors.items?.[index] &&
                      Object.keys(errors.items[index]).length > 0;
                    return (
                      <View
                        key={index}
                        style={[
                          styles.itemCard,
                          {
                            backgroundColor: theme.backgroundElement,
                            borderColor: hasError ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        <View style={styles.itemCardTop}>
                          <Text
                            style={[styles.itemDesc, { color: theme.text }]}
                            numberOfLines={2}
                          >
                            {item.description || '—'}
                          </Text>
                          <Text style={[styles.itemAmt, { color: theme.money }]}>
                            {formatINR(
                              (Number(item.quantity) || 0) *
                                (Number(item.unitRate) || 0) *
                                (1 - (Number(item.discountPercent) || 0) / 100)
                            )}
                          </Text>
                        </View>
                        <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
                          {item.quantity} × <Text style={{ color: theme.money }}>{formatINR(Number(item.unitRate) || 0)}</Text>
                          {Number(item.discountPercent) > 0
                            ? ` − ${item.discountPercent}%`
                            : ''}
                          {' · '}
                          {item.supplyTreatment === 'taxable'
                            ? `GST ${item.gstRatePercent}%`
                            : item.supplyTreatment === 'exempt'
                            ? 'Exempt'
                            : 'Non-GST'}
                          {item.hsnSac ? ` · HSN/SAC ${item.hsnSac}` : ''}
                        </Text>
                        <View style={styles.itemActions}>
                          <Pressable onPress={() => openEditItem(index)} hitSlop={8}>
                            <Text style={[styles.itemAction, { color: theme.accent }]}>
                              Edit
                            </Text>
                          </Pressable>
                          <Pressable onPress={() => handleItemDelete(index)} hitSlop={8}>
                            <Text style={[styles.itemAction, { color: theme.textSecondary }]}>
                              Remove
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              <Pressable
                onPress={openAddItem}
                style={[
                  styles.addItemBtn,
                  { borderColor: errors.itemList ? theme.accent : theme.outline, backgroundColor: theme.backgroundElement },
                ]}
              >
                <Text style={[styles.addItemText, { color: theme.money }]}>
                  + Add line item
                </Text>
              </Pressable>
            </Section>

            {/* ── Tax summary ─────────────────────────────────────────── */}
            {liveSummary ? (
              <View
                style={[
                  styles.summaryCard,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}
              >
                <Text style={[styles.summaryTitle, { color: theme.textSecondary }]}>
                  TAX SUMMARY
                </Text>
                <SummaryRow
                  label="Taxable value"
                  value={formatINR(liveSummary.taxableTotal)}
                  theme={theme}
                />
                {isInterState ? (
                  <SummaryRow
                    label="Total IGST"
                    value={formatINR(liveSummary.totalIgst)}
                    theme={theme}
                  />
                ) : (
                  <>
                    <SummaryRow
                      label="Total CGST"
                      value={formatINR(liveSummary.totalCgst)}
                      theme={theme}
                    />
                    <SummaryRow
                      label="Total SGST"
                      value={formatINR(liveSummary.totalSgst)}
                      theme={theme}
                    />
                  </>
                )}
                <View
                  style={[styles.summaryDivider, { backgroundColor: theme.border }]}
                />
                <SummaryRow
                  label="Grand total"
                  value={formatINR(liveSummary.grandTotal)}
                  theme={theme}
                  bold
                />
              </View>
            ) : null}

            {/* ── Notes ───────────────────────────────────────────────── */}
            <Section title="Notes" theme={theme}>
              <Text style={[styles.fieldLabel, { color: theme.text }]}>
                Notes{' '}
                <Text style={[styles.optional, { color: theme.muted }]}>
                  (Optional)
                </Text>
              </Text>
              <TextInput
                value={form.notes}
                onChangeText={(v) => updateField('notes', v)}
                placeholder="Payment instructions, remarks…"
                placeholderTextColor={theme.placeholder}
                autoCapitalize="sentences"
                multiline
                textAlignVertical="top"
                maxLength={MAX_NOTES_LENGTH}
                style={[inputStyle(!!errors.notes), styles.multilineInput]}
              />
              <Text style={[styles.charCount, { color: theme.muted }]}>
                {form.notes.length}/{MAX_NOTES_LENGTH}
              </Text>
              {errors.notes ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.notes}
                </Text>
              ) : null}
            </Section>

            {/* ── Terms ───────────────────────────────────────────────── */}
            <Section title="Terms & conditions" theme={theme}>
              <Text style={[styles.fieldLabel, { color: theme.text }]}>
                Terms{' '}
                <Text style={[styles.optional, { color: theme.muted }]}>
                  (Optional)
                </Text>
              </Text>
              <TextInput
                value={form.terms}
                onChangeText={(v) => updateField('terms', v)}
                placeholder="Late payment policy, warranty, delivery terms…"
                placeholderTextColor={theme.placeholder}
                autoCapitalize="sentences"
                multiline
                textAlignVertical="top"
                maxLength={MAX_TERMS_LENGTH}
                style={[inputStyle(!!errors.terms), styles.multilineInput]}
              />
              <Text style={[styles.charCount, { color: theme.muted }]}>
                {form.terms.length}/{MAX_TERMS_LENGTH}
              </Text>
              {errors.terms ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.terms}
                </Text>
              ) : null}
            </Section>

            {/* ── Actions ─────────────────────────────────────────────── */}
            <View style={styles.formActions}>
              <Pressable
                onPress={onCancel}
                style={[styles.formBtn, styles.cancelFormBtn, { borderColor: theme.outline, backgroundColor: theme.backgroundElement }]}
              >
                <Text style={[styles.cancelFormText, { color: theme.accent }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={handleSubmit}
                style={[styles.formBtn, { backgroundColor: theme.accent }]}
              >
                <Text style={styles.submitFormText}>{submitLabel}</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Item modal ───────────────────────────────────────────────────── */}
      <Modal
        visible={itemModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setItemModalVisible(false)}
      >
        <View style={[styles.modalContainer, { backgroundColor: theme.background }]}>
          <InvoiceItemForm
            initialValues={
              editingItemIndex !== null
                ? form.items[editingItemIndex]
                : undefined
            }
            itemIndex={editingItemIndex ?? form.items.length}
            isInterState={isInterState}
            documentType={form.documentType}
            onSave={handleItemSave}
            onCancel={() => setItemModalVisible(false)}
          />
        </View>
      </Modal>

      {/* ── State picker modal ───────────────────────────────────────────── */}
      <Modal
        visible={statePickerVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setStatePickerVisible(false)}
      >
        <View style={[styles.modalContainer, { backgroundColor: theme.background }]}>
          <View style={styles.statePickerModal}>
            <View style={[styles.statePickerHeader, { borderBottomColor: theme.border }]}>
              <Text style={[styles.statePickerTitle, { color: theme.text }]}>
                Place of supply
              </Text>
              <Pressable onPress={() => setStatePickerVisible(false)} hitSlop={8}>
                <Text style={[styles.statePickerClose, { color: theme.accent }]}>
                  Done
                </Text>
              </Pressable>
            </View>
            <ScrollView>
              {INDIA_STATE_CODES.map((state) => {
                const isSelected = form.placeOfSupply === state.code;
                return (
                  <Pressable
                    key={state.code}
                    onPress={() => {
                      updateField('placeOfSupply', state.code);
                      setStatePickerVisible(false);
                    }}
                    style={[
                      styles.stateRow,
                      {
                        backgroundColor: isSelected
                          ? theme.backgroundSelected
                          : 'transparent',
                        borderBottomColor: theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.stateCode, { color: theme.textSecondary }]}>
                      {state.code}
                    </Text>
                    <Text style={[styles.stateName, { color: theme.text }]}>
                      {state.name}
                    </Text>
                    {isSelected ? (
                      <Text style={{ color: theme.accent, marginLeft: 'auto' }}>✓</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Section({
  title,
  children,
  theme,
}: {
  title: string;
  children: React.ReactNode;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>
        {title.toUpperCase()}
      </Text>
      {children}
    </View>
  );
}

function SummaryRow({
  label,
  value,
  theme,
  bold,
}: {
  label: string;
  value: string;
  theme: (typeof Colors)[keyof typeof Colors];
  bold?: boolean;
}) {
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, { color: theme.text }, bold && styles.summaryBold]}>
        {label}
      </Text>
      <Text style={[styles.summaryValue, { color: theme.money }, bold && styles.summaryBold]}>
        {value}
      </Text>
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
    fontSize: 24,
    fontWeight: '700',
    marginBottom: Spacing.one,
  },
  subheading: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.four,
  },
  section: {
    marginBottom: Spacing.four,
  },
  sectionTitle: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: Spacing.two,
  },
  fieldLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  optional: {
    fontWeight: '400',
    fontSize: 12,
  },
  hint: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.one,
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
  multilineInput: {
    minHeight: 100,
    paddingTop: Spacing.three,
  },
  charCount: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    textAlign: 'right',
    marginTop: Spacing.one,
  },
  docTypeList: {
    gap: Spacing.two,
  },
  docTypeCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.three,
  },
  docTypeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  docTypeText: {
    flex: 1,
  },
  docTypeLabel: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  docTypeDesc: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: 2,
  },
  statePicker: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statePickerText: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    flex: 1,
  },
  statePickerChevron: {
    fontFamily: Fonts.sans,
    fontSize: 16,
  },
  interStateHint: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.one,
  },
  clientScrollContent: {
    gap: Spacing.two,
    paddingRight: Spacing.two,
    marginBottom: Spacing.two,
  },
  clientChip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '500',
  },
  clientCard: {
    borderWidth: 1,
    borderRadius: 6,
    padding: Spacing.three,
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  clientName: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
  },
  clientMeta: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  itemList: {
    gap: Spacing.two,
    marginBottom: Spacing.two,
  },
  itemCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: Spacing.three,
  },
  itemCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  itemDesc: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  itemAmt: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },
  itemMeta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginBottom: Spacing.two,
  },
  itemActions: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  itemAction: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  addItemBtn: {
    minHeight: 48,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addItemText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  summaryCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.three,
    marginBottom: Spacing.four,
  },
  summaryTitle: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: Spacing.two,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: Spacing.one,
  },
  summaryLabel: {
    fontFamily: Fonts.sans,
    fontSize: 14,
  },
  summaryValue: {
    fontFamily: Fonts.sans,
    fontSize: 14,
  },
  summaryBold: {
    fontWeight: '700',
    fontSize: 15,
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
  },
  formActions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  formBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelFormBtn: {
    borderWidth: 1,
  },
  cancelFormText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  submitFormText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  modalContainer: {
    flex: 1,
  },
  statePickerModal: {
    flex: 1,
  },
  statePickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  statePickerTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '700',
  },
  statePickerClose: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  stateCode: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    width: 28,
  },
  stateName: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    flex: 1,
  },
});
