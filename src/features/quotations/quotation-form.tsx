/**
 * QuotationForm
 *
 * Full-screen form for creating or editing a quotation.
 * Manages a list of line items, an optional quotation-level discount,
 * client selection, and notes. Shows a live totals summary.
 */

import { Reveal } from '@/components/ui/motion';
import { useState } from "react";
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
  useColorScheme,
  View,
} from "react-native";

import { Colors, Fonts, Spacing, MaxContentWidth, Surfaces } from '@/constants/theme';
import type { Client } from "@/features/clients/types";
import { calcItemTotal, calcTotalsFromRaw } from "./calculations";
import { formatINR, formatPercent } from "./formatting";
import QuotationLineItemForm from "./quotation-line-item-form";
import type { QuotationFormData, QuotationItemFormData } from "./types";
import type { QuotationFormErrors } from "./validation";
import {
  isQuotationFormValid,
  MAX_NOTES_LENGTH,
  validateQuotationForm,
} from "./validation";

export type QuotationSubmitAction = "draft" | "finalize";

type Props = {
  initialValues?: QuotationFormData;
  clients: Client[];
  isEditing?: boolean;
  saving?: boolean;
  errorMessage?: string | null;
  onSubmit: (data: QuotationFormData, action: QuotationSubmitAction) => void;
  onCancel: () => void;
  submitLabel?: string;
};

const emptyForm: QuotationFormData = {
  clientId: "",
  items: [],
  notes: "",
  discountPercent: "",
};

/** Convert QuotationItemFormData to numeric values for preview calculations. */
function parseItemForCalc(item: QuotationItemFormData) {
  return {
    quantity: Number(item.quantity) || 0,
    unitRate: Number(item.unitRate) || 0,
    discountPercent: Number(item.discountPercent) || 0,
  };
}

export default function QuotationForm({
  initialValues = emptyForm,
  clients,
  isEditing = false,
  saving = false,
  errorMessage = null,
  onSubmit,
  onCancel,
  submitLabel,
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === "dark" ? "dark" : "light"];

  const [form, setForm] = useState<QuotationFormData>(initialValues);
  const [errors, setErrors] = useState<QuotationFormErrors>({});
  const [pendingAction, setPendingAction] =
    useState<QuotationSubmitAction | null>(null);

  // Item editing state
  const [itemModalVisible, setItemModalVisible] = useState(false);
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);

  function updateField<K extends keyof QuotationFormData>(
    field: K,
    value: QuotationFormData[K],
  ) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (field === "discountPercent" && errors.discountPercent) {
      setErrors((prev) => ({ ...prev, discountPercent: undefined }));
    }
  }

  // ── Item management ──────────────────────────────────────────────────────

  function openAddItem() {
    setEditingItemIndex(null);
    setItemModalVisible(true);
  }

  function openEditItem(index: number) {
    setEditingItemIndex(index);
    setItemModalVisible(true);
  }

  function handleItemSave(itemData: QuotationItemFormData) {
    setForm((prev) => {
      const items = [...prev.items];
      if (editingItemIndex !== null) {
        items[editingItemIndex] = itemData;
      } else {
        items.push(itemData);
      }
      return { ...prev, items };
    });
    // Clear item-list error once at least one item exists
    if (errors.itemList) {
      setErrors((prev) => ({ ...prev, itemList: undefined }));
    }
    setItemModalVisible(false);
  }

  function handleItemDelete(index: number) {
    Alert.alert(
      "Remove item?",
      "This line item will be removed from the quotation.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            setForm((prev) => ({
              ...prev,
              items: prev.items.filter((_, i) => i !== index),
            }));
          },
        },
      ],
    );
  }

  // ── Totals (live preview) ────────────────────────────────────────────────

  const liveTotals = (() => {
    const rawItems = form.items.map(parseItemForCalc);
    const disc = Number(form.discountPercent) || 0;
    return calcTotalsFromRaw(rawItems, disc);
  })();

  // ── Submit ───────────────────────────────────────────────────────────────

  function handleSubmit(action: QuotationSubmitAction) {
    if (saving) return;
    const validationErrors = validateQuotationForm(form);
    setErrors(validationErrors);
    if (!isQuotationFormValid(validationErrors)) return;
    setPendingAction(action);
    onSubmit(form, action);
  }

  // ── Render ───────────────────────────────────────────────────────────────

  const inputBase = (hasError?: boolean) => [
    styles.input,
    {
      color: theme.text,
      backgroundColor: theme.backgroundElement,
      borderColor: hasError ? theme.accent : theme.border,
    },
  ];

  const selectedClient = clients.find((c) => c.id === form.clientId);

  return (
    <>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scroll}
        >
          <View style={styles.container}>
            <Text style={[styles.heading, { color: theme.text }]}>
              {isEditing || submitLabel?.includes("Update")
                ? "Edit quotation"
                : "New quotation"}
            </Text>
            <Text style={[styles.subheading, { color: theme.textSecondary }]}>
              Add line items, then review the totals before saving.
            </Text>

            {/* ── Client selector ─────────────────────────────────────── */}
            <Section title="Client" theme={theme}>
              {clients.length === 0 ? (
                <Text style={[styles.hint, { color: theme.muted }]}>
                  No clients saved yet. You can still save this quotation
                  without one.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.clientScroll}
                  contentContainerStyle={styles.clientScrollContent}
                >
                  <Pressable
                    onPress={() => updateField("clientId", "")}
                    style={[
                      styles.clientChip,
                      {
                        backgroundColor:
                          form.clientId === ""
                            ? theme.accent
                            : theme.backgroundElement,
                        borderColor:
                          form.clientId === "" ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color:
                            form.clientId === ""
                              ? "#FFFFFF"
                              : theme.textSecondary,
                        },
                      ]}
                    >
                      No client
                    </Text>
                  </Pressable>

                  {clients.map((client) => (
                    <Pressable
                      key={client.id}
                      onPress={() => updateField("clientId", client.id)}
                      style={[
                        styles.clientChip,
                        {
                          backgroundColor:
                            form.clientId === client.id
                              ? theme.accent
                              : theme.backgroundElement,
                          borderColor:
                            form.clientId === client.id
                              ? theme.accent
                              : theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          {
                            color:
                              form.clientId === client.id
                                ? "#FFFFFF"
                                : theme.text,
                          },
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
                    styles.selectedClientCard,
                    {
                      backgroundColor: theme.backgroundSelected,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <Text
                    style={[styles.selectedClientName, { color: theme.text }]}
                  >
                    {selectedClient.name}
                  </Text>
                  {selectedClient.businessName ? (
                    <Text
                      style={[
                        styles.selectedClientMeta,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {selectedClient.businessName}
                    </Text>
                  ) : null}
                  <Text
                    style={[
                      styles.selectedClientMeta,
                      { color: theme.textSecondary },
                    ]}
                  >
                    {selectedClient.phone}
                  </Text>
                </View>
              ) : null}
            </Section>

            {/* ── Line items ───────────────────────────────────────────── */}
            <Section title="Line items" theme={theme}>
              {errors.itemList ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.itemList}
                </Text>
              ) : null}

              {form.items.length > 0 ? (
                <View style={styles.itemList}>
                  {form.items.map((item, index) => {
                    const { quantity, unitRate, discountPercent } =
                      parseItemForCalc(item);
                    const total = calcItemTotal(
                      quantity,
                      unitRate,
                      discountPercent,
                    );
                    const itemError = errors.items?.[index];
                    const hasError =
                      itemError && Object.keys(itemError).length > 0;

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
                        <View style={styles.itemCardMain}>
                          <Text
                            style={[
                              styles.itemDescription,
                              { color: theme.text },
                            ]}
                            numberOfLines={2}
                          >
                            {item.description || "—"}
                          </Text>
                          <Text
                            style={[styles.itemTotal, { color: theme.money }]}
                          >
                            {formatINR(total)}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.itemMeta,
                            { color: theme.textSecondary },
                          ]}
                        >
                          {item.quantity} ×{" "}
                          <Text style={{ color: theme.money }}>
                            {formatINR(Number(item.unitRate) || 0)}
                          </Text>
                          {Number(item.discountPercent) > 0
                            ? ` − ${formatPercent(Number(item.discountPercent))}`
                            : ""}
                        </Text>
                        <View style={styles.itemActions}>
                          <Pressable
                            onPress={() => openEditItem(index)}
                            hitSlop={8}
                          >
                            <Text
                              style={[
                                styles.itemAction,
                                { color: theme.accent },
                              ]}
                            >
                              Edit
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => handleItemDelete(index)}
                            hitSlop={8}
                          >
                            <Text
                              style={[
                                styles.itemAction,
                                { color: theme.textSecondary },
                              ]}
                            >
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
                  {
                    borderColor: errors.itemList ? theme.accent : theme.outline,
                    backgroundColor: theme.backgroundElement,
                  },
                ]}
              >
                <Text style={[styles.addItemText, { color: theme.money }]}>
                  + Add line item
                </Text>
              </Pressable>
            </Section>

            {/* ── Quotation-level discount ─────────────────────────────── */}
            <Section title="Quotation discount" theme={theme}>
              <Text style={[styles.fieldLabel, { color: theme.text }]}>
                Discount %{" "}
                <Text style={[styles.optional, { color: theme.muted }]}>
                  (Optional — applied to the subtotal)
                </Text>
              </Text>
              <TextInput
                value={form.discountPercent}
                onChangeText={(v) => updateField("discountPercent", v)}
                placeholder="0"
                placeholderTextColor={theme.placeholder}
                keyboardType="decimal-pad"
                style={inputBase(!!errors.discountPercent)}
              />
              {errors.discountPercent ? (
                <Text style={[styles.error, { color: theme.accent }]}>
                  {errors.discountPercent}
                </Text>
              ) : null}
            </Section>

            {/* ── Totals summary ───────────────────────────────────────── */}
            {form.items.length > 0 ? (
              <View
                style={[
                  styles.totalsCard,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.border,
                  },
                ]}
              >
                <TotalsRow
                  label="Subtotal"
                  value={formatINR(liveTotals.subtotal)}
                  theme={theme}
                />
                {liveTotals.discountAmount > 0 ? (
                  <TotalsRow
                    label={`Discount (${formatPercent(Number(form.discountPercent) || 0)})`}
                    value={`−${formatINR(liveTotals.discountAmount)}`}
                    theme={theme}
                    muted
                  />
                ) : null}
                <View
                  style={[
                    styles.totalsDivider,
                    { backgroundColor: theme.border },
                  ]}
                />
                <TotalsRow
                  label="Grand total"
                  value={formatINR(liveTotals.grandTotal)}
                  theme={theme}
                  bold
                />
              </View>
            ) : null}

            {/* ── Notes ───────────────────────────────────────────────── */}
            <Section title="Notes" theme={theme}>
              <Text style={[styles.fieldLabel, { color: theme.text }]}>
                Notes{" "}
                <Text style={[styles.optional, { color: theme.muted }]}>
                  (Optional — printed on the quotation)
                </Text>
              </Text>
              <TextInput
                value={form.notes}
                onChangeText={(v) => updateField("notes", v)}
                placeholder="Terms, validity period, payment instructions…"
                placeholderTextColor={theme.placeholder}
                autoCapitalize="sentences"
                multiline
                textAlignVertical="top"
                maxLength={MAX_NOTES_LENGTH}
                style={[inputBase(), styles.notesInput]}
              />
              <Text style={[styles.charCount, { color: theme.muted }]}>
                {form.notes.length}/{MAX_NOTES_LENGTH}
              </Text>
            </Section>

            {/* ── Actions ─────────────────────────────────────────────── */}
            {errorMessage ? (
              <Text
                accessibilityRole="alert"
                style={[styles.formError, { color: theme.accent }]}
              >
                {errorMessage}
              </Text>
            ) : null}
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Save draft keeps this quotation editable. Finalize locks it and
              marks it as sent.
            </Text>
            <View style={styles.formActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel quotation form"
                disabled={saving}
                onPress={onCancel}
                style={[
                  styles.formBtn,
                  styles.cancelFormBtn,
                  {
                    borderColor: theme.outline,
                    backgroundColor: theme.backgroundElement,
                    opacity: saving ? 0.6 : 1,
                  },
                ]}
              >
                <Text style={[styles.cancelFormText, { color: theme.accent }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save quotation as draft"
                disabled={saving}
                onPress={() => handleSubmit("draft")}
                style={[
                  styles.formBtn,
                  styles.draftFormBtn,
                  {
                    borderColor: theme.accent,
                    opacity: saving ? 0.6 : 1,
                  },
                ]}
              >
                <Text style={[styles.draftFormText, { color: theme.accent }]}>
                  {saving && pendingAction === "draft" ? "Saving…" : "Save draft"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Finalize quotation"
                disabled={saving}
                onPress={() => handleSubmit("finalize")}
                style={[
                  styles.formBtn,
                  { backgroundColor: theme.success, opacity: saving ? 0.7 : 1 },
                ]}
              >
                <Text style={styles.submitFormText}>
                  {saving && pendingAction === "finalize"
                    ? "Finalizing…"
                    : "Finalize"}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Line item modal ─────────────────────────────────────────────── */}
      <Modal
        visible={itemModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setItemModalVisible(false)}
      >
        <View
          style={[styles.modalContainer, { backgroundColor: theme.background }]}
        >
          <QuotationLineItemForm
            initialValues={
              editingItemIndex !== null
                ? form.items[editingItemIndex]
                : undefined
            }
            itemIndex={editingItemIndex ?? form.items.length}
            onSave={handleItemSave}
            onCancel={() => setItemModalVisible(false)}
          />
        </View>
      </Modal>
    </>
  );
}

// ── Sub-components ──────────────────────────────────────────────────────────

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
    <Reveal>
    <View dataSet={{ qf: 'glass' }} style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>
        {title.toUpperCase()}
      </Text>
      {children}
    </View>
    </Reveal>
  );
}

function TotalsRow({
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
  const labelColor = muted ? theme.textSecondary : theme.text;
  return (
    <View style={styles.totalsRow}>
      <Text style={[styles.totalsLabel, { color: labelColor }, bold && styles.totalsBold]}>
        {label}
      </Text>
      <Text style={[styles.totalsValue, { color: theme.money }, bold && styles.totalsBold]}>
        {value}
      </Text>
    </View>
  );
}

// ── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  container: {
    padding: Spacing.three,
    paddingBottom: Spacing.six,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: "700",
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
    ...Surfaces.glass,
    borderRadius: 18,
    padding: Spacing.three,
  },
  sectionTitle: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
    marginBottom: Spacing.two,
  },
  fieldLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: Spacing.one,
  },
  optional: {
    fontWeight: "400",
    fontSize: 12,
  },
  hint: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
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
  notesInput: {
    minHeight: 100,
    paddingTop: Spacing.three,
  },
  charCount: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    textAlign: "right",
    marginTop: Spacing.one,
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.one,
    marginBottom: Spacing.one,
  },
  clientScroll: {
    marginBottom: Spacing.two,
  },
  clientScrollContent: {
    gap: Spacing.two,
    paddingRight: Spacing.two,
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
    fontWeight: "500",
  },
  selectedClientCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  selectedClientName: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: "600",
  },
  selectedClientMeta: {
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
  itemCardMain: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  itemDescription: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: "600",
    flex: 1,
  },
  itemTotal: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: "700",
  },
  itemMeta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginBottom: Spacing.two,
  },
  itemActions: {
    flexDirection: "row",
    gap: Spacing.three,
  },
  itemAction: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: "600",
  },
  addItemBtn: {
    minHeight: 48,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  addItemText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: "600",
  },
  totalsCard: {
    borderWidth: 1,
    padding: Spacing.three,
    marginBottom: Spacing.four,
    borderRadius: 18,
    boxShadow: Surfaces.raised.boxShadow,
  },
  totalsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: Spacing.two,
  },
  totalsLabel: {
    fontFamily: Fonts.sans,
    fontSize: 14,
  },
  totalsValue: {
    fontFamily: Fonts.sans,
    fontSize: 14,
  },
  totalsBold: {
    fontWeight: "700",
    fontSize: 16,
  },
  totalsDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
  },
  formActions: {
    flexDirection: "row",
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  formBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
  cancelFormBtn: {
    borderWidth: 1,
  },
  cancelFormText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: "600",
  },
  draftFormBtn: {
    borderWidth: 1,
    backgroundColor: "#FFFFFF",
  },
  draftFormText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: "600",
  },
  formError: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
    marginTop: Spacing.three,
  },
  submitFormText: {
    color: "#FFFFFF",
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: "600",
  },
  modalContainer: {
    flex: 1,
  },
});
