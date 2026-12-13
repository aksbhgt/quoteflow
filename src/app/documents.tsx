import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useColorScheme,
} from 'react-native';

import { Colors, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import { getClients } from '@/features/clients/client-storage';
import type { Client } from '@/features/clients/types';
import { formatINR } from '@/features/quotations/formatting';
import QuotationForm from '@/features/quotations/quotation-form';
import {
    createQuotation,
    deleteQuotation,
    getQuotations,
    updateQuotation,
} from '@/features/quotations/quotation-storage';
import type { Quotation, QuotationFormData, QuotationItem } from '@/features/quotations/types';

type ScreenMode = 'list' | 'add' | 'details' | 'edit';

const STATUS_LABELS: Record<Quotation['status'], string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
};

const STATUS_COLORS: Record<
  Quotation['status'],
  { bg: string; text: string }
> = {
  draft: { bg: '#E8E4DB', text: '#5A5445' },
  sent: { bg: '#DDE8F5', text: '#1D4F8C' },
  accepted: { bg: '#D9EFE2', text: '#1E6040' },
  declined: { bg: '#F5DEDD', text: '#8C2820' },
  expired: { bg: '#E8E4DB', text: '#888070' },
};

export default function DocumentsScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [selected, setSelected] = useState<Quotation | null>(null);
  const [mode, setMode] = useState<ScreenMode>('list');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      setLoadError('');
      const [qs, cs] = await Promise.all([getQuotations(), getClients()]);
      setQuotations(qs);
      setClients(cs);
    } catch {
      setLoadError('Could not load quotations. Tap to retry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, [loadAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return quotations;
    return quotations.filter((quot) => {
      const clientName =
        quot.clientSnapshot?.name ?? quot.clientSnapshot?.businessName ?? '';
      return (
        quot.quotationNumber.toLowerCase().includes(q) ||
        clientName.toLowerCase().includes(q) ||
        STATUS_LABELS[quot.status].toLowerCase().includes(q)
      );
    });
  }, [quotations, search]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function handleCreate(data: QuotationFormData) {
    try {
      setSaving(true);
      const clientSnapshot = buildClientSnapshot(data.clientId, clients);
      await createQuotation(data, clientSnapshot);
      await loadAll();
      setMode('list');
    } catch {
      Alert.alert('Error', 'Could not save this quotation. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(data: QuotationFormData) {
    if (!selected) return;
    try {
      setSaving(true);
      const clientSnapshot = buildClientSnapshot(data.clientId, clients);
      await updateQuotation(selected.id, data, clientSnapshot);
      await loadAll();
      setSelected(null);
      setMode('list');
    } catch {
      Alert.alert('Error', 'Could not update this quotation. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function handleDelete() {
    if (!selected) return;
    Alert.alert(
      'Delete quotation?',
      `${selected.quotationNumber} will be permanently deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteQuotation(selected.id);
              await loadAll();
              setSelected(null);
              setMode('list');
            } catch {
              Alert.alert('Error', 'Could not delete this quotation.');
            }
          },
        },
      ]
    );
  }

  function goBack() {
    if (mode === 'edit') {
      setMode('details');
    } else {
      setSelected(null);
      setMode('list');
    }
  }

  // ── Screen routing ─────────────────────────────────────────────────────────

  const screenStyle = [styles.screen, { backgroundColor: theme.background }];

  if (mode === 'add') {
    return (
      <View style={screenStyle}>
        <View style={styles.content}>
          <QuotationForm
            clients={clients}
            onSubmit={handleCreate}
            onCancel={goBack}
            submitLabel={saving ? 'Saving…' : 'Save quotation'}
          />
        </View>
      </View>
    );
  }

  if (mode === 'edit' && selected) {
    const initialValues: QuotationFormData = {
      clientId: selected.clientId ?? '',
      items: selected.items.map((item) => ({
        description: item.description,
        quantity: String(item.quantity),
        unitRate: String(item.unitRate),
        discountPercent:
          item.discountPercent > 0 ? String(item.discountPercent) : '',
      })),
      notes: selected.notes ?? '',
      discountPercent:
        selected.discountPercent > 0 ? String(selected.discountPercent) : '',
    };

    return (
      <View style={screenStyle}>
        <View style={styles.content}>
          <QuotationForm
            initialValues={initialValues}
            clients={clients}
            onSubmit={handleUpdate}
            onCancel={goBack}
            submitLabel={saving ? 'Updating…' : 'Update quotation'}
          />
        </View>
      </View>
    );
  }

  if (mode === 'details' && selected) {
    const statusStyle = STATUS_COLORS[selected.status];
    const isDraft = selected.status === 'draft';

    return (
      <View style={screenStyle}>
        <ScrollView contentContainerStyle={styles.content}>
          <Pressable onPress={goBack} hitSlop={8}>
            <Text style={[styles.backLink, { color: theme.accent }]}>
              ← Quotations
            </Text>
          </Pressable>

          {/* Header */}
          <View style={styles.detailHeader}>
            <View style={styles.detailHeaderMain}>
              <Text style={[styles.detailNumber, { color: theme.text }]}>
                {selected.quotationNumber}
              </Text>
              <View
                style={[
                  styles.statusBadge,
                  { backgroundColor: statusStyle.bg },
                ]}
              >
                <Text style={[styles.statusText, { color: statusStyle.text }]}>
                  {STATUS_LABELS[selected.status]}
                </Text>
              </View>
            </View>
            <Text style={[styles.detailDate, { color: theme.textSecondary }]}>
              Created {formatDate(selected.createdAt)}
            </Text>
          </View>

          {/* Client */}
          {selected.clientSnapshot ? (
            <DetailCard theme={theme} title="Client">
              <Text style={[styles.detailPrimary, { color: theme.text }]}>
                {selected.clientSnapshot.name}
              </Text>
              {selected.clientSnapshot.businessName ? (
                <Text
                  style={[styles.detailSecondary, { color: theme.textSecondary }]}
                >
                  {selected.clientSnapshot.businessName}
                </Text>
              ) : null}
              <Text
                style={[styles.detailSecondary, { color: theme.textSecondary }]}
              >
                {selected.clientSnapshot.phone}
              </Text>
              {selected.clientSnapshot.email ? (
                <Text
                  style={[styles.detailSecondary, { color: theme.textSecondary }]}
                >
                  {selected.clientSnapshot.email}
                </Text>
              ) : null}
              {selected.clientSnapshot.billingAddress ? (
                <Text
                  style={[styles.detailSecondary, { color: theme.textSecondary }]}
                >
                  {selected.clientSnapshot.billingAddress}
                </Text>
              ) : null}
            </DetailCard>
          ) : null}

          {/* Line items */}
          <DetailCard theme={theme} title="Line items">
            {selected.items.map((item, i) => (
              <LineItemRow
                key={item.id}
                item={item}
                theme={theme}
                isLast={i === selected.items.length - 1}
              />
            ))}
          </DetailCard>

          {/* Totals */}
          <DetailCard theme={theme} title="Totals">
            <TotalRow
              label="Subtotal"
              value={formatINR(selected.subtotal)}
              theme={theme}
            />
            {selected.discountAmount > 0 ? (
              <TotalRow
                label={`Discount (${selected.discountPercent}%)`}
                value={`−${formatINR(selected.discountAmount)}`}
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
            <TotalRow
              label="Grand total"
              value={formatINR(selected.grandTotal)}
              theme={theme}
              bold
            />
          </DetailCard>

          {/* Notes */}
          {selected.notes ? (
            <DetailCard theme={theme} title="Notes">
              <Text style={[styles.notesText, { color: theme.text }]}>
                {selected.notes}
              </Text>
            </DetailCard>
          ) : null}

          {/* Actions — only drafts can be edited or deleted */}
          {isDraft ? (
            <View style={styles.detailActions}>
              <Pressable
                onPress={() => setMode('edit')}
                style={[styles.actionBtn, { backgroundColor: theme.accent }]}
              >
                <Text style={styles.actionBtnTextPrimary}>Edit quotation</Text>
              </Pressable>
              <Pressable
                onPress={handleDelete}
                style={[
                  styles.actionBtn,
                  { borderWidth: 1, borderColor: theme.accent },
                ]}
              >
                <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>
                  Delete draft
                </Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      </View>
    );
  }

  // ── List view ──────────────────────────────────────────────────────────────

  return (
    <View style={screenStyle}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <Text style={[styles.heading, { color: theme.text }]}>Quotations</Text>
        <Text style={[styles.description, { color: theme.textSecondary }]}>
          Estimates and proposals for your clients.
        </Text>

        <Pressable
          onPress={() => setMode('add')}
          style={[styles.addBtn, { backgroundColor: theme.accent }]}
        >
          <Text style={styles.addBtnText}>+ New quotation</Text>
        </Pressable>

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search number, client or status…"
          placeholderTextColor={theme.muted}
          style={[
            styles.searchInput,
            {
              color: theme.text,
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
            },
          ]}
        />

        {loadError ? (
          <Pressable onPress={() => void loadAll()}>
            <Text style={[styles.errorRetry, { color: theme.accent }]}>
              {loadError}
            </Text>
          </Pressable>
        ) : null}

        {loading ? (
          <ActivityIndicator color={theme.accent} style={styles.loader} />
        ) : filtered.length === 0 ? (
          <EmptyState
            isEmpty={quotations.length === 0}
            theme={theme}
          />
        ) : (
          <View style={styles.list}>
            {filtered.map((q) => (
              <QuotationCard
                key={q.id}
                quotation={q}
                theme={theme}
                onPress={() => {
                  setSelected(q);
                  setMode('details');
                }}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// ── Pure sub-components ──────────────────────────────────────────────────────

function QuotationCard({
  quotation,
  theme,
  onPress,
}: {
  quotation: Quotation;
  theme: (typeof Colors)[keyof typeof Colors];
  onPress: () => void;
}) {
  const statusStyle = STATUS_COLORS[quotation.status];
  const clientLabel =
    quotation.clientSnapshot?.businessName ??
    quotation.clientSnapshot?.name ??
    'No client';

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.card,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
        },
      ]}
    >
      <View style={styles.cardTop}>
        <View style={styles.cardMeta}>
          <Text style={[styles.cardNumber, { color: theme.text }]}>
            {quotation.quotationNumber}
          </Text>
          <View
            style={[styles.statusBadge, { backgroundColor: statusStyle.bg }]}
          >
            <Text style={[styles.statusText, { color: statusStyle.text }]}>
              {STATUS_LABELS[quotation.status]}
            </Text>
          </View>
        </View>
        <Text style={[styles.cardAmount, { color: theme.text }]}>
          {formatINR(quotation.grandTotal)}
        </Text>
      </View>
      <Text style={[styles.cardClient, { color: theme.textSecondary }]}>
        {clientLabel}
      </Text>
      <Text style={[styles.cardDate, { color: theme.muted }]}>
        {formatDate(quotation.createdAt)}
      </Text>
    </Pressable>
  );
}

function DetailCard({
  title,
  children,
  theme,
}: {
  title: string;
  children: React.ReactNode;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <View style={styles.detailSection}>
      <Text style={[styles.detailSectionTitle, { color: theme.textSecondary }]}>
        {title.toUpperCase()}
      </Text>
      <View
        style={[
          styles.detailCard,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: theme.border,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

function LineItemRow({
  item,
  theme,
  isLast,
}: {
  item: QuotationItem;
  theme: (typeof Colors)[keyof typeof Colors];
  isLast: boolean;
}) {
  return (
    <View
      style={[
        styles.lineItem,
        !isLast && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <View style={styles.lineItemMain}>
        <Text style={[styles.lineItemDesc, { color: theme.text }]}>
          {item.description}
        </Text>
        <Text style={[styles.lineItemTotal, { color: theme.text }]}>
          {formatINR(item.total)}
        </Text>
      </View>
      <Text style={[styles.lineItemMeta, { color: theme.textSecondary }]}>
        {item.quantity} × {formatINR(item.unitRate)}
        {item.discountPercent > 0 ? ` − ${item.discountPercent}%` : ''}
      </Text>
    </View>
  );
}

function TotalRow({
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
  const color = muted ? theme.textSecondary : theme.text;
  return (
    <View style={styles.totalsRow}>
      <Text
        style={[styles.totalsLabel, { color }, bold && styles.totalsBold]}
      >
        {label}
      </Text>
      <Text
        style={[styles.totalsValue, { color }, bold && styles.totalsBold]}
      >
        {value}
      </Text>
    </View>
  );
}

function EmptyState({
  isEmpty,
  theme,
}: {
  isEmpty: boolean;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <View
      style={[
        styles.emptyCard,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
        },
      ]}
    >
      <Text style={[styles.emptyTitle, { color: theme.text }]}>
        {isEmpty ? 'No quotations yet' : 'No matching quotations'}
      </Text>
      <Text style={[styles.emptyDescription, { color: theme.textSecondary }]}>
        {isEmpty
          ? 'Create your first quotation to send an estimate to a client.'
          : 'Try searching with a different number, client name or status.'}
      </Text>
    </View>
  );
}

// ── Utilities ────────────────────────────────────────────────────────────────

function buildClientSnapshot(
  clientId: string,
  clients: Client[]
): import('@/features/quotations/types').ClientSnapshot | null {
  if (!clientId) return null;
  const client = clients.find((c) => c.id === clientId);
  if (!client) return null;
  return {
    name: client.name,
    businessName: client.businessName,
    phone: client.phone,
    email: client.email,
    billingAddress: client.billingAddress,
    gstin: client.gstin,
  };
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: Spacing.three,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingTop: Spacing.five,
    paddingBottom: Spacing.six,
    flexGrow: 1,
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: Spacing.two,
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: Spacing.four,
  },
  addBtn: {
    minHeight: 48,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.three,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  searchInput: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginBottom: Spacing.four,
  },
  errorRetry: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginBottom: Spacing.three,
  },
  loader: {
    marginTop: Spacing.five,
  },
  list: {
    gap: Spacing.two,
  },
  card: {
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.three,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.one,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  cardNumber: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  cardAmount: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  cardClient: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    marginBottom: Spacing.one,
  },
  cardDate: {
    fontFamily: Fonts.sans,
    fontSize: 12,
  },
  statusBadge: {
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  statusText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.four,
    alignItems: 'center',
  },
  emptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  emptyDescription: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  backLink: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: Spacing.four,
  },
  detailHeader: {
    marginBottom: Spacing.four,
  },
  detailHeaderMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  detailNumber: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: '700',
  },
  detailDate: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  detailSection: {
    marginBottom: Spacing.three,
  },
  detailSectionTitle: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: Spacing.two,
  },
  detailCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.three,
  },
  detailPrimary: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  detailSecondary: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
  },
  lineItem: {
    paddingVertical: Spacing.two + 2,
  },
  lineItemMain: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  lineItemDesc: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  lineItemTotal: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },
  lineItemMeta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
  },
  totalsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
    fontWeight: '700',
    fontSize: 16,
  },
  totalsDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
  },
  notesText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 22,
  },
  detailActions: {
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  actionBtn: {
    minHeight: 48,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnTextPrimary: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  actionBtnTextOutline: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
});
