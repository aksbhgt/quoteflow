import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Colors, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import type { Invoice } from '@/features/invoices/types';
import { formatINR } from '@/features/quotations/formatting';

type Theme = (typeof Colors)[keyof typeof Colors];

const DOC_TYPE_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
};

type Props = {
  visible: boolean;
  invoice: Invoice | null;
  theme: Theme;
  busyAction: 'preview' | 'share' | 'save' | null;
  onClose: () => void;
  onShare: () => void;
  onSave: () => void;
};

function formatPreviewDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function InvoicePreviewModal({
  visible,
  invoice,
  theme,
  busyAction,
  onClose,
  onShare,
  onSave,
}: Props) {
  if (!invoice) return null;

  const isDraft = invoice.status === 'draft';
  const isCancelled = invoice.status === 'cancelled';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <View style={[styles.headerBar, { backgroundColor: theme.backgroundElement, borderBottomColor: theme.border }]}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Invoice Preview
          </Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close preview">
            <Text style={[styles.closeLink, { color: theme.accent }]}>Close</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View
            testID="invoice-preview-sheet"
            style={[
              styles.sheet,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
            ]}
          >
            {/* Document Header (no personal watermark in preview) */}
            <View style={[styles.docTop, { borderBottomColor: theme.accent }]}>
              <View style={styles.docTopLeft}>
                <Text style={[styles.docTitle, { color: theme.accent }]}>
                  {DOC_TYPE_LABELS[invoice.documentType].toUpperCase()}
                </Text>
                <Text style={[styles.docSubtitle, { color: theme.textSecondary }]}>
                  {isDraft
                    ? 'Draft invoice preview'
                    : isCancelled
                      ? 'Cancelled invoice record'
                      : 'Finalized invoice'}
                </Text>
              </View>
              <View style={styles.docTopRight}>
                <Text style={[styles.docNumber, { color: theme.text }]}>
                  {invoice.invoiceNumber ?? 'DRAFT'}
                </Text>
                <View style={[styles.statusPill, { backgroundColor: theme.backgroundSelected, borderColor: theme.outlineSoft }]}>
                  <Text style={[styles.statusPillText, { color: theme.accent }]}>
                    {invoice.status.toUpperCase()}
                  </Text>
                </View>
              </View>
            </View>

            {/* Supplier & Client */}
            <View style={styles.partyGrid}>
              <View style={styles.partyCol}>
                <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>SUPPLIER</Text>
                <Text style={[styles.partyName, { color: theme.text }]}>
                  {invoice.supplierSnapshot.businessName || invoice.supplierSnapshot.name}
                </Text>
                {invoice.supplierSnapshot.businessName && invoice.supplierSnapshot.name ? (
                  <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                    Owner: {invoice.supplierSnapshot.name}
                  </Text>
                ) : null}
                {invoice.supplierSnapshot.gstin ? (
                  <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                    GSTIN: {invoice.supplierSnapshot.gstin}
                  </Text>
                ) : null}
                {invoice.supplierSnapshot.address ? (
                  <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                    {invoice.supplierSnapshot.address}
                  </Text>
                ) : null}
                {invoice.supplierSnapshot.stateCode ? (
                  <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                    State code: {invoice.supplierSnapshot.stateCode}
                  </Text>
                ) : null}
              </View>

              <View style={styles.partyCol}>
                <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>CLIENT</Text>
                {invoice.clientSnapshot ? (
                  <>
                    <Text style={[styles.partyName, { color: theme.text }]}>
                      {invoice.clientSnapshot.businessName || invoice.clientSnapshot.name}
                    </Text>
                    {invoice.clientSnapshot.businessName ? (
                      <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                        Attn: {invoice.clientSnapshot.name}
                      </Text>
                    ) : null}
                    <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                      Phone: {invoice.clientSnapshot.phone}
                    </Text>
                    {invoice.clientSnapshot.email ? (
                      <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                        {invoice.clientSnapshot.email}
                      </Text>
                    ) : null}
                    {invoice.clientSnapshot.gstin ? (
                      <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                        GSTIN: {invoice.clientSnapshot.gstin}
                      </Text>
                    ) : null}
                    {invoice.clientSnapshot.billingAddress ? (
                      <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                        {invoice.clientSnapshot.billingAddress}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={[styles.metaLine, { color: theme.muted }]}>No client selected</Text>
                )}
              </View>
            </View>

            {/* Metadata */}
            <View style={[styles.metaBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
              <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                Created: {formatPreviewDate(invoice.createdAt)}
                {invoice.finalizedAt ? `  ·  Finalized: ${formatPreviewDate(invoice.finalizedAt)}` : ''}
                {invoice.financialYear ? `  ·  FY: ${invoice.financialYear}` : ''}
              </Text>
              <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                Place of supply: {invoice.placeOfSupply} ({invoice.isInterState ? 'Inter-state — IGST' : 'Intra-state — CGST + SGST'})
              </Text>
            </View>

            {/* Line Items */}
            <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: Spacing.three }]}>
              LINE ITEMS
            </Text>
            {invoice.items.map((item, idx) => (
              <View
                key={item.id || String(idx)}
                style={[
                  styles.itemRow,
                  { borderBottomColor: theme.border },
                  idx === invoice.items.length - 1 && styles.itemRowLast,
                ]}
              >
                <View style={styles.itemHeader}>
                  <Text style={[styles.itemDesc, { color: theme.text }]}>
                    {idx + 1}. {item.description}
                  </Text>
                  <Text style={[styles.itemTotal, { color: theme.money }]}>
                    {formatINR(item.lineTotal)}
                  </Text>
                </View>
                <Text style={[styles.itemSub, { color: theme.textSecondary }]}>
                  {item.quantity} × {formatINR(item.unitRate)}
                  {item.discountPercent > 0 ? ` · Disc ${item.discountPercent}%` : ''}
                  {item.supplyTreatment === 'taxable'
                    ? ` · GST ${item.gstRatePercent}%`
                    : ` · ${item.supplyTreatment.replace(/_/g, ' ')}`}
                  {item.hsnSac ? ` · HSN/SAC ${item.hsnSac}` : ''}
                  {` · Taxable ${formatINR(item.taxableValue)}`}
                </Text>
              </View>
            ))}

            {/* Tax & Totals */}
            <View style={[styles.totalsBox, { borderTopColor: theme.border }]}>
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>Taxable value</Text>
                <Text style={[styles.totalValue, { color: theme.money }]}>
                  {formatINR(invoice.taxSummary.taxableTotal)}
                </Text>
              </View>
              {invoice.isInterState ? (
                <View style={styles.totalRow}>
                  <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>IGST</Text>
                  <Text style={[styles.totalValue, { color: theme.money }]}>
                    {formatINR(invoice.taxSummary.totalIgst)}
                  </Text>
                </View>
              ) : (
                <>
                  <View style={styles.totalRow}>
                    <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>CGST</Text>
                    <Text style={[styles.totalValue, { color: theme.money }]}>
                      {formatINR(invoice.taxSummary.totalCgst)}
                    </Text>
                  </View>
                  <View style={styles.totalRow}>
                    <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>SGST</Text>
                    <Text style={[styles.totalValue, { color: theme.money }]}>
                      {formatINR(invoice.taxSummary.totalSgst)}
                    </Text>
                  </View>
                </>
              )}
              <View style={[styles.grandRow, { borderTopColor: theme.accent }]}>
                <Text style={[styles.grandLabel, { color: theme.text }]}>Grand Total</Text>
                <Text style={[styles.grandValue, { color: theme.money }]}>
                  {formatINR(invoice.taxSummary.grandTotal)}
                </Text>
              </View>
            </View>

            {invoice.notes ? (
              <View style={styles.noteSection}>
                <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>NOTES</Text>
                <Text style={[styles.noteText, { color: theme.text }]}>{invoice.notes}</Text>
              </View>
            ) : null}

            {invoice.terms ? (
              <View style={styles.noteSection}>
                <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>TERMS & CONDITIONS</Text>
                <Text style={[styles.noteText, { color: theme.text }]}>{invoice.terms}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={[styles.footerBar, { backgroundColor: theme.backgroundElement, borderTopColor: theme.border }]}>
          <Pressable
            disabled={busyAction !== null}
            onPress={onShare}
            style={[styles.footerBtn, { borderColor: theme.accent, borderWidth: 1, opacity: busyAction ? 0.65 : 1 }]}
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
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { fontFamily: Fonts.sans, fontSize: 17, fontWeight: '700' },
  closeLink: { fontFamily: Fonts.sans, fontSize: 15, fontWeight: '600' },
  scrollContent: {
    padding: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  sheet: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.four,
  },
  docTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 2,
    paddingBottom: Spacing.three,
    marginBottom: Spacing.three,
    gap: Spacing.two,
  },
  docTopLeft: { flex: 1 },
  docTopRight: { alignItems: 'flex-end' },
  docTitle: { fontFamily: Fonts.sans, fontSize: 20, fontWeight: '700' },
  docSubtitle: { fontFamily: Fonts.sans, fontSize: 12, marginTop: 2 },
  docNumber: { fontFamily: Fonts.monoBold, fontSize: 14 },
  statusPill: {
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
  },
  statusPillText: { fontFamily: Fonts.sans, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  partyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
    marginBottom: Spacing.three,
  },
  partyCol: { flex: 1, minWidth: 220 },
  sectionLabel: {
    fontFamily: Fonts.sans,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  partyName: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '700', marginBottom: 2 },
  metaLine: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 18 },
  metaBox: {
    borderWidth: 1,
    borderRadius: 6,
    padding: Spacing.two,
    gap: 2,
  },
  itemRow: {
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemRowLast: { borderBottomWidth: 0 },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  itemDesc: { fontFamily: Fonts.sans, fontSize: 13, fontWeight: '600', flex: 1 },
  itemTotal: { fontFamily: Fonts.sans, fontSize: 13, fontWeight: '700' },
  itemSub: { fontFamily: Fonts.sans, fontSize: 11, marginTop: 2, lineHeight: 16 },
  totalsBox: {
    borderTopWidth: 1,
    marginTop: Spacing.three,
    paddingTop: Spacing.two,
    gap: 4,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  totalLabel: { fontFamily: Fonts.sans, fontSize: 13 },
  totalValue: { fontFamily: Fonts.sans, fontSize: 13, fontWeight: '600' },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1.5,
    marginTop: Spacing.one,
    paddingTop: Spacing.two,
  },
  grandLabel: { fontFamily: Fonts.sans, fontSize: 15, fontWeight: '700' },
  grandValue: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: '700' },
  noteSection: { marginTop: Spacing.three },
  noteText: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 19 },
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
