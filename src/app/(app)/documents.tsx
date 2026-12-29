import { ScreenTransition, useReducedMotion } from '@/components/ui/motion';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
/**
 * DocumentsScreen
 *
 * Combined screen for Quotations and Invoices, switched by a tab bar at the top.
 *
 * Quotation tab: list, search, create, details, edit draft, delete draft.
 * Invoice tab:   list, search, create, convert from quotation, details (with
 *                full GST tax breakdown), edit draft, delete draft, finalize
 *                (with confirmation), cancel finalized.
 *
 * ⚠ INVOICE DISCLAIMER (shown in UI)
 * Local AsyncStorage numbering is for single-device use only. It is NOT safe
 * for statutory GST invoicing in a multi-device or multi-user environment.
 * A production deployment requires a Supabase transactional RPC. CA review
 * is required before using these invoices for statutory filing.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import {
  buildInvoiceShareSummary,
  buildQuotationShareSummary,
  createPdfObjectUrl,
  type DocumentShareResult,
  getInvoicePdfFilename,
  getQuotationPdfFilename,
  previewPdfBytes,
  revokePdfObjectUrl,
  saveDocumentPdf,
  shareDocumentPdf,
} from '@/features/documents/pdf-export';
import { buildInvoicePdfBytes, buildQuotationPdfBytes } from '@/features/documents/pdf-builder';
import { PdfPreviewModal } from '@/features/documents/pdf-preview-modal';
import { ShareFallbackModal } from '@/features/documents/share-fallback-modal';

import { Colors, Fonts, MaxContentWidth, Spacing, Surfaces } from '@/constants/theme';
import { cacheBusinessProfile, getBusinessProfile } from '@/features/business-profile/business-profile-storage';
import type { BusinessProfile } from '@/features/business-profile/types';
import {
  businessProfileFormDataFromRemote,
  getExistingBusinessProfile,
} from '@/features/auth/auth-service';
import { getClientApiErrorMessage, getClients } from '@/features/clients/client-storage';
import type { Client } from '@/features/clients/types';
import {
  convertQuotationWithBusinessProfile,
  createInvoiceWithBusinessProfile,
  finalizeInvoiceWithBusinessProfile,
  InvoiceBusinessProfileRequiredError,
  supplierSnapshotFromBusinessProfile,
  updateInvoiceWithBusinessProfile,
} from '@/features/invoices/business-profile-workflows';
import {
  cancelFinalizationConfirmation,
  completeSuccessfulFinalization,
  executeFinalizationConfirmation,
  failFinalizationConfirmation,
  INITIAL_FINALIZATION_CONFIRMATION_STATE,
  openFinalizationConfirmation,
} from '@/features/invoices/finalization-confirmation';
import InvoiceForm from '@/features/invoices/invoice-form';
import { InvoiceScreenLayout } from '@/features/invoices/invoice-screen-layout';
import {
  cancelInvoice,
  deleteInvoice,
  getInvoiceById,
  getInvoices,
  InvoiceValidationError,
} from '@/features/invoices/invoice-storage';
import {
  cancelInvoiceCancelConfirmation,
  executeInvoiceCancellation,
  INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE,
  openInvoiceCancelConfirmation,
  replaceInvoiceInList,
  resolveCancelledInvoiceAfterRefresh,
  type InvoiceCancelConfirmationState,
} from '@/features/invoices/cancel-confirmation';
import type { Invoice, InvoiceFormData } from '@/features/invoices/types';
import { INDIA_STATE_CODES } from '@/features/invoices/types';
import { firstInvoiceFormError } from '@/features/invoices/validation';
import { formatINR } from '@/features/quotations/formatting';
import QuotationForm, { type QuotationSubmitAction } from '@/features/quotations/quotation-form';
import { QuotationFinalizationConfirmationModal } from '@/features/quotations/quotation-finalization-confirmation-modal';
import {
  cancelQuotationFinalizationConfirmation,
  executeQuotationFinalization,
  INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE,
  openQuotationFinalizationConfirmation,
  replaceQuotationInList,
  type QuotationFinalizationConfirmationState,
} from '@/features/quotations/finalization-confirmation';
import { QuotationDeleteConfirmationModal } from '@/features/quotations/quotation-delete-confirmation-modal';
import {
  cancelQuotationDeleteConfirmation,
  executeQuotationDeletion,
  INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE,
  openQuotationDeleteConfirmation,
  removeQuotationFromList,
  type QuotationDeleteConfirmationState,
} from '@/features/quotations/delete-confirmation';
import {
  createQuotation,
  deleteQuotation,
  finalizeQuotation,
  getQuotations,
  QuotationFinalizeError,
  updateQuotation,
} from '@/features/quotations/quotation-storage';
import type { Quotation, QuotationFormData, QuotationItem } from '@/features/quotations/types';

// ─── Types ─────────────────────────────────────────────────────────────────

type DocTab = 'quotations' | 'invoices';
type QuotationMode = 'list' | 'add' | 'details' | 'edit';
type InvoiceMode = 'list' | 'add' | 'details' | 'edit' | 'convert';

// ─── Status display maps ────────────────────────────────────────────────────

const Q_STATUS_LABELS: Record<Quotation['status'], string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
};

const Q_STATUS_COLORS: Record<Quotation['status'], { bg: string; text: string }> = {
  draft:     { bg: '#E8E4DB', text: '#5A5445' },
  sent:      { bg: '#DDE8F5', text: '#1D4F8C' },
  accepted:  { bg: '#D9EFE2', text: '#1E6040' },
  declined:  { bg: '#F5DEDD', text: '#8C2820' },
  expired:   { bg: '#E8E4DB', text: '#888070' },
};

const INV_STATUS_LABELS: Record<Invoice['status'], string> = {
  draft:     'Draft',
  finalized: 'Finalized',
  cancelled: 'Cancelled',
};

const INV_STATUS_COLORS: Record<Invoice['status'], { bg: string; text: string }> = {
  draft:     { bg: '#E8E4DB', text: '#5A5445' },
  finalized: { bg: '#D9EFE2', text: '#1E6040' },
  cancelled: { bg: '#F5DEDD', text: '#8C2820' },
};

const DOC_TYPE_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice:    'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
};

// ─── Component ──────────────────────────────────────────────────────────────

export default function DocumentsRoute() {
  return (
    <View style={{ flex: 1, backgroundColor: Colors.light.background }}>
      <ScreenTransition>
        <DocumentsScreen />
      </ScreenTransition>
    </View>
  );
}

function DocumentsScreen() {
  const params = useLocalSearchParams<{ tab?: string; documentId?: string }>();
  const router = useRouter();
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [pdfBusy, setPdfBusy] = useState<'preview' | 'share' | 'save' | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{
    url: string;
    title: string;
    filename: string;
    document: 'quotation' | 'invoice';
  } | null>(null);
  const [shareFallback, setShareFallback] = useState<DocumentShareResult | null>(null);

  const pdfPreviewUrl = pdfPreview?.url;
  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) revokePdfObjectUrl(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  const closePdfPreview = () => {
    setPdfPreview(null);
  };

  const openPdfPreview = async (
    pdfBytes: Uint8Array,
    title: string,
    filename: string,
    documentType: 'quotation' | 'invoice'
  ) => {
    if (Platform.OS === 'web') {
      const url = createPdfObjectUrl(pdfBytes);
      setPdfPreview({ url, title, filename, document: documentType });
      return;
    }
    await previewPdfBytes(pdfBytes, filename);
  };

  const runDocumentAction = async (
    action: 'share' | 'save',
    params: {
      filename: string;
      title: string;
      text: string;
      pdfBytes: Uint8Array;
    }
  ) => {
    if (pdfBusy) return;
    try {
      setPdfBusy(action);
      if (action === 'share') {
        const result = await shareDocumentPdf(params);
        if (result.method === 'fallback') {
          setShareFallback(result);
        }
      } else {
        const saved = await saveDocumentPdf(params);
        if (saved.verified) {
          Alert.alert('PDF saved', `${params.filename} saved to your ${saved.locationLabel}.`);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to complete PDF action.';
      if (/cancel/i.test(message)) return;
      Alert.alert('PDF action failed', message);
    } finally {
      setPdfBusy(null);
    }
  };

  const handleQuotationPdf = async (action: 'preview' | 'share' | 'save') => {
    if (!selectedQuotation) return;
    const filename = getQuotationPdfFilename(selectedQuotation);
    if (action === 'preview') {
      if (pdfBusy) return;
      try {
        setPdfBusy('preview');
        const pdfBytes = buildQuotationPdfBytes(selectedQuotation, businessProfile, {
          includeWatermark: false,
        });
        await openPdfPreview(
          pdfBytes,
          `Quotation ${selectedQuotation.quotationNumber}`,
          filename,
          'quotation'
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to open preview.';
        Alert.alert('Preview failed', message);
      } finally {
        setPdfBusy(null);
      }
      return;
    }
    const { title, text } = buildQuotationShareSummary(selectedQuotation);
    const pdfBytes = buildQuotationPdfBytes(selectedQuotation, businessProfile, {
      includeWatermark: true,
    });
    await runDocumentAction(action, { filename, title, text, pdfBytes });
  };

  const handleInvoicePdf = async (action: 'preview' | 'share' | 'save') => {
    if (!selectedInvoice) return;
    const filename = getInvoicePdfFilename(selectedInvoice);
    if (action === 'preview') {
      if (pdfBusy) return;
      try {
        setPdfBusy('preview');
        const pdfBytes = buildInvoicePdfBytes(selectedInvoice, { includeWatermark: false });
        await openPdfPreview(
          pdfBytes,
          `Invoice ${selectedInvoice.invoiceNumber ?? 'Draft'}`,
          filename,
          'invoice'
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to open preview.';
        Alert.alert('Preview failed', message);
      } finally {
        setPdfBusy(null);
      }
      return;
    }
    const { title, text } = buildInvoiceShareSummary(selectedInvoice);
    const pdfBytes = buildInvoicePdfBytes(selectedInvoice, { includeWatermark: true });
    await runDocumentAction(action, { filename, title, text, pdfBytes });
  };

  // Tab state
  const activeTab: DocTab = params.tab === 'invoices' ? 'invoices' : 'quotations';



  // Shared data
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');

  // Quotation state
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(null);
  const [quotationMode, setQuotationMode] = useState<QuotationMode>('list');
  const [quotationSearch, setQuotationSearch] = useState('');
  const [quotationNotice, setQuotationNotice] = useState<string | null>(null);
  const [quotationDeleteConfirmation, setQuotationDeleteConfirmation] =
    useState<QuotationDeleteConfirmationState>(
      INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE
    );
  const quotationDeleteInFlight = useRef(false);
  const [quotationFormError, setQuotationFormError] = useState<string | null>(null);
  const [quotationFinalizationConfirmation, setQuotationFinalizationConfirmation] =
    useState<QuotationFinalizationConfirmationState>(
      INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE
    );
  const quotationFinalizationInFlight = useRef(false);

  // Invoice state
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [invoiceMode, setInvoiceMode] = useState<InvoiceMode>('list');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [convertPickerVisible, setConvertPickerVisible] = useState(false);
  const [conversionQuotation, setConversionQuotation] = useState<Quotation | null>(null);
  const [placeOfSupplyPickerVisible, setPlaceOfSupplyPickerVisible] = useState(false);
  const [finalizationConfirmation, setFinalizationConfirmation] = useState(
    INITIAL_FINALIZATION_CONFIRMATION_STATE
  );
  const finalizationInFlight = useRef(false);
  const [invoiceDeleteConfirmation, setInvoiceDeleteConfirmation] = useState<{
    visible: boolean;
    submitting: boolean;
    error: string | null;
  }>({ visible: false, submitting: false, error: null });
  const invoiceDeleteInFlight = useRef(false);
  const [invoiceCancelConfirmation, setInvoiceCancelConfirmation] =
    useState<InvoiceCancelConfirmationState>(
      INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE
    );
  const invoiceCancelInFlight = useRef(false);
  const [invoiceNotice, setInvoiceNotice] = useState<string | null>(null);
  const profileAvailable =
    businessProfile !== null && !profileLoading && !profileError;

  // ── Load ──────────────────────────────────────────────────────────────────

  const loadAll = useCallback(async () => {
    try {
      setLoadError('');
      const [qs, invs, cs] = await Promise.all([
        getQuotations(),
        getInvoices(),
        getClients(),
      ]);
      setQuotations(qs);
      setInvoices(invs);
      setClients(cs);
      // Reconcile selected records with fresh server state so detail views never
      // show stale status after mutations/refresh.
      setSelectedQuotation((prev) => (prev ? qs.find((q) => q.id === prev.id) ?? null : prev));
      setSelectedInvoice((prev) => (prev ? invs.find((inv) => inv.id === prev.id) ?? null : prev));
      return { quotations: qs, invoices: invs, clients: cs };
    } catch (error) {
      setLoadError(getClientApiErrorMessage(error, 'Could not load data. Tap to retry.'));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshClients = useCallback(async () => {
    try {
      const cs = await getClients();
      setClients(cs);
    } catch {
      // Load errors are surfaced by loadAll; keep the last known list here.
    }
  }, []);

  const loadBusinessProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError('');
    try {
      const remoteProfile = await getExistingBusinessProfile();
      if (remoteProfile) {
        const cached = await cacheBusinessProfile(
          businessProfileFormDataFromRemote(remoteProfile)
        );
        setBusinessProfile(cached);
        return;
      }
      // Fallback for bootstrap/offline recovery edge cases.
      setBusinessProfile(await getBusinessProfile());
    } catch (error) {
      const local = await getBusinessProfile().catch(() => null);
      if (local) {
        setBusinessProfile(local);
        setProfileError('');
      } else {
        setBusinessProfile(null);
        setProfileError(getClientApiErrorMessage(error, 'Could not load the business profile.'));
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadBusinessProfile();
      void loadAll();
    }, [loadBusinessProfile, loadAll])
  );

  // Open a document selected from the dashboard Recent Documents list.
  useEffect(() => {
    const requestedId =
      typeof params.documentId === 'string' ? params.documentId.trim() : '';
    if (!requestedId || loading) return;
    const quotation = quotations.find((item) => item.id === requestedId);
    if (quotation) {
      queueMicrotask(() => {
        setQuotationNotice(null);
        setQuotationFormError(null);
        setSelectedQuotation(quotation);
        setQuotationMode('details');
        router.setParams({ documentId: '' });
      });
      return;
    }
    const invoice = invoices.find((item) => item.id === requestedId);
    if (invoice) {
      queueMicrotask(() => {
        setInvoiceNotice(null);
        setSelectedInvoice(invoice);
        setInvoiceMode('details');
        router.setParams({ documentId: '' });
      });
    }
  }, [params.documentId, loading, quotations, invoices, router]);

  // ── Filtered lists ────────────────────────────────────────────────────────

  const filteredQuotations = useMemo(() => {
    const q = quotationSearch.trim().toLowerCase();
    if (!q) return quotations;
    return quotations.filter((quot) => {
      const clientName =
        quot.clientSnapshot?.name ?? quot.clientSnapshot?.businessName ?? '';
      return (
        quot.quotationNumber.toLowerCase().includes(q) ||
        clientName.toLowerCase().includes(q) ||
        Q_STATUS_LABELS[quot.status].toLowerCase().includes(q)
      );
    });
  }, [quotations, quotationSearch]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((inv) => {
      const clientName =
        inv.clientSnapshot?.name ?? inv.clientSnapshot?.businessName ?? '';
      const num = inv.invoiceNumber ?? '';
      return (
        num.toLowerCase().includes(q) ||
        clientName.toLowerCase().includes(q) ||
        INV_STATUS_LABELS[inv.status].toLowerCase().includes(q) ||
        DOC_TYPE_LABELS[inv.documentType].toLowerCase().includes(q)
      );
    });
  }, [invoices, invoiceSearch]);

  // ── Quotation handlers ────────────────────────────────────────────────────

  async function handleCreateQuotation(
    data: QuotationFormData,
    action: QuotationSubmitAction = 'draft'
  ) {
    if (saving) return;
    try {
      setSaving(true);
      setQuotationFormError(null);
      const clientSnapshot = buildClientSnapshot(data.clientId, clients);
      const created = await createQuotation(data, clientSnapshot, {
        finalize: action === 'finalize',
      });
      await loadAll();
      setQuotationNotice(
        action === 'finalize'
          ? `${created.quotationNumber} was marked as sent.`
          : `${created.quotationNumber} was saved as a draft.`
      );
      setQuotationMode('list');
    } catch (error) {
      if (error instanceof QuotationFinalizeError) {
        await showSavedButNotFinalized(error);
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not save this quotation. Please try again.';
      setQuotationFormError(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateQuotation(
    data: QuotationFormData,
    action: QuotationSubmitAction = 'draft'
  ) {
    if (!selectedQuotation || saving) return;
    try {
      setSaving(true);
      setQuotationFormError(null);
      const clientSnapshot = snapshotForEdit(data.clientId, clients, selectedQuotation);
      const updated = await updateQuotation(
        selectedQuotation.id,
        data,
        clientSnapshot,
        selectedQuotation.version,
        { finalize: action === 'finalize' }
      );
      await loadAll();
      setQuotationNotice(
        action === 'finalize'
          ? `${updated.quotationNumber} was marked as sent.`
          : `${updated.quotationNumber} was saved as a draft.`
      );
      setSelectedQuotation(null);
      setQuotationMode('list');
    } catch (error) {
      if (error instanceof QuotationFinalizeError) {
        await showSavedButNotFinalized(error);
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not update this quotation. Please try again.';
      setQuotationFormError(message);
    } finally {
      setSaving(false);
    }
  }

  // The draft is already saved, so leave the form: resubmitting would duplicate it.
  async function showSavedButNotFinalized(error: QuotationFinalizeError) {
    await loadAll();
    setSelectedQuotation(error.saved);
    setQuotationMode('details');
    setQuotationNotice(
      `${error.saved.quotationNumber} was saved as a draft but could not be finalized: ${error.message}`
    );
  }

  function handleFinalizeQuotation() {
    if (!selectedQuotation || selectedQuotation.status !== 'draft' || saving) return;
    setQuotationNotice(null);
    setQuotationFinalizationConfirmation(openQuotationFinalizationConfirmation());
  }

  function cancelFinalizeQuotation() {
    if (quotationFinalizationInFlight.current) return;
    setQuotationFinalizationConfirmation((prev) =>
      cancelQuotationFinalizationConfirmation(prev)
    );
  }

  async function confirmFinalizeQuotation() {
    if (
      !selectedQuotation ||
      selectedQuotation.status !== 'draft' ||
      quotationFinalizationInFlight.current
    ) {
      return;
    }
    const target = selectedQuotation;
    quotationFinalizationInFlight.current = true;
    try {
      const result = await executeQuotationFinalization(
        quotationFinalizationConfirmation,
        target.id,
        () => finalizeQuotation(target.id, target.version),
        (error) =>
          error instanceof Error && error.message
            ? error.message
            : 'Could not finalize this quotation. Please try again.',
        (started) => setQuotationFinalizationConfirmation(started)
      );
      setQuotationFinalizationConfirmation(result.state);
      if (result.quotation) {
        const finalized = result.quotation;
        setQuotations((prev) => replaceQuotationInList(prev, finalized));
        setSelectedQuotation(finalized);
        setQuotationNotice(
          `${finalized.quotationNumber} was marked as sent and can no longer be edited or deleted.`
        );
        const refreshed = await loadAll();
        if (!refreshed) {
          setLoadError(
            'Quotation was finalized, but the document list could not be refreshed.'
          );
        }
      }
    } finally {
      quotationFinalizationInFlight.current = false;
    }
  }

  function handleDeleteQuotation() {
    if (!selectedQuotation || quotationDeleteInFlight.current) return;
    setQuotationNotice(null);
    setQuotationDeleteConfirmation(openQuotationDeleteConfirmation());
  }

  function cancelDeleteQuotation() {
    if (quotationDeleteInFlight.current) return;
    setQuotationDeleteConfirmation((prev) =>
      cancelQuotationDeleteConfirmation(prev)
    );
  }

  async function confirmDeleteQuotation() {
    if (!selectedQuotation || quotationDeleteInFlight.current) return;
    const target = selectedQuotation;
    quotationDeleteInFlight.current = true;
    try {
      const result = await executeQuotationDeletion(
        quotationDeleteConfirmation,
        target.id,
        () => deleteQuotation(target.id, target.version),
        (error) =>
          error instanceof Error && error.message
            ? error.message
            : 'Could not delete this quotation. Please try again.',
        (started) => setQuotationDeleteConfirmation(started)
      );
      setQuotationDeleteConfirmation(result.state);
      if (result.deletedQuotationId) {
        setQuotations((prev) =>
          removeQuotationFromList(prev, result.deletedQuotationId as string)
        );
        setSelectedQuotation(null);
        setQuotationMode('list');
        setQuotationNotice(`${target.quotationNumber} was deleted.`);
      }
    } finally {
      quotationDeleteInFlight.current = false;
    }
  }

  function openNewQuotation() {
    setQuotationNotice(null);
    setQuotationFormError(null);
    setQuotationMode('add');
    void refreshClients();
  }

  function goBackQuotation() {
    setQuotationFinalizationConfirmation(
      INITIAL_QUOTATION_FINALIZATION_CONFIRMATION_STATE
    );
    if (quotationMode === 'edit') {
      setQuotationMode('details');
    } else {
      setQuotationFormError(null);
      setSelectedQuotation(null);
      setQuotationMode('list');
    }
  }

  // ── Invoice handlers ──────────────────────────────────────────────────────

  async function handleCreateInvoice(data: InvoiceFormData) {
    if (saving || profileLoading || !businessProfile) return;
    try {
      setSaving(true);
      const clientSnapshot = buildClientSnapshot(data.clientId, clients);
      await createInvoiceWithBusinessProfile(data, clientSnapshot);
      await loadAll();
      setInvoiceMode('list');
    } catch (error) {
      showInvoiceError('Could not save invoice', error);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateInvoice(data: InvoiceFormData) {
    if (!selectedInvoice || saving || profileLoading || !businessProfile) return;
    try {
      setSaving(true);
      const clientSnapshot = snapshotForEdit(data.clientId, clients, selectedInvoice);
      await updateInvoiceWithBusinessProfile(
        selectedInvoice.id,
        data,
        clientSnapshot,
        selectedInvoice.version
      );
      await loadAll();
      setSelectedInvoice(null);
      setInvoiceMode('list');
    } catch (error) {
      showInvoiceError('Could not update invoice', error);
    } finally {
      setSaving(false);
    }
  }

  function handleDeleteInvoice() {
    if (!selectedInvoice) return;
    if (selectedInvoice.status !== 'draft' && selectedInvoice.status !== 'cancelled') return;
    setInvoiceDeleteConfirmation({ visible: true, submitting: false, error: null });
  }

  function cancelDeleteInvoice() {
    if (invoiceDeleteInFlight.current) return;
    setInvoiceDeleteConfirmation({ visible: false, submitting: false, error: null });
  }

  async function confirmDeleteInvoice() {
    if (!selectedInvoice || invoiceDeleteInFlight.current) return;
    if (selectedInvoice.status !== 'draft' && selectedInvoice.status !== 'cancelled') return;
    invoiceDeleteInFlight.current = true;
    setInvoiceDeleteConfirmation((prev) => ({ ...prev, submitting: true, error: null }));
    const target = selectedInvoice;
    try {
      await deleteInvoice(target.id, target.version);
      await loadAll();
      setInvoiceDeleteConfirmation({ visible: false, submitting: false, error: null });
      setInvoices((prev) => prev.filter((inv) => inv.id !== target.id));
      setSelectedInvoice(null);
      setInvoiceMode('list');
      setInvoiceNotice(
        `${target.invoiceNumber ?? 'Draft invoice'} was deleted.`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not delete this invoice.';
      setInvoiceDeleteConfirmation((prev) => ({ ...prev, submitting: false, error: message }));
    } finally {
      invoiceDeleteInFlight.current = false;
    }
  }

  function handleFinalizeInvoice() {
    if (!selectedInvoice || !profileAvailable || saving) return;
    setFinalizationConfirmation(openFinalizationConfirmation());
  }

  async function confirmFinalizeInvoice() {
    if (!selectedInvoice || finalizationInFlight.current) return;

    finalizationInFlight.current = true;
    try {
      const execution = await executeFinalizationConfirmation(
        finalizationConfirmation,
        () => finalizeInvoiceWithBusinessProfile(selectedInvoice.id, selectedInvoice.version),
        (started) => {
          setFinalizationConfirmation(started);
          setSaving(true);
        },
        (error) =>
          error instanceof InvoiceValidationError
            ? firstInvoiceFormError(error.fieldErrors) ?? error.message
            : error instanceof Error
              ? error.message
              : 'Please try again.'
      );
      if (!execution.started) return;

      if (execution.value) {
        const completion = completeSuccessfulFinalization(
          execution.value,
          async () => (await loadAll()) !== null
        );
        setSelectedInvoice(execution.value);
        setFinalizationConfirmation(INITIAL_FINALIZATION_CONFIRMATION_STATE);
        const completed = await completion;
        if (completed.refreshFailed) {
          setLoadError(
            'Invoice finalized successfully, but could not refresh the document list.'
          );
        }
      } else {
        setFinalizationConfirmation(
          failFinalizationConfirmation(
            execution.state,
            `Could not finalize invoice: ${
              execution.state.error ?? 'Please try again.'
            }`
          )
        );
      }
    } finally {
      finalizationInFlight.current = false;
      setSaving(false);
    }
  }

  function cancelFinalizeInvoice() {
    setFinalizationConfirmation(
      cancelFinalizationConfirmation(finalizationConfirmation)
    );
  }

  function handleCancelInvoice() {
    if (
      !selectedInvoice ||
      selectedInvoice.status !== 'finalized' ||
      invoiceCancelInFlight.current
    ) {
      return;
    }
    setInvoiceNotice(null);
    setInvoiceCancelConfirmation(openInvoiceCancelConfirmation());
  }

  function cancelCancelInvoice() {
    if (invoiceCancelInFlight.current) return;
    setInvoiceCancelConfirmation((prev) =>
      cancelInvoiceCancelConfirmation(prev)
    );
  }

  async function confirmCancelInvoice() {
    if (
      !selectedInvoice ||
      selectedInvoice.status !== 'finalized' ||
      invoiceCancelInFlight.current
    ) {
      return;
    }
    const target = selectedInvoice;
    invoiceCancelInFlight.current = true;
    try {
      const result = await executeInvoiceCancellation(
        invoiceCancelConfirmation,
        target.id,
        () => cancelInvoice(target.id, target.version),
        (error) =>
          error instanceof Error && error.message
            ? error.message
            : 'Could not cancel this invoice. Please try again.',
        (started) => setInvoiceCancelConfirmation(started)
      );
      setInvoiceCancelConfirmation(result.state);
      if (result.invoice) {
        // Never trust the cancel response alone. Re-fetch server truth.
        const refreshedInvoice = await getInvoiceById(target.id);
        const refreshed = await loadAll();
        const resolved = resolveCancelledInvoiceAfterRefresh(
          target.id,
          result.invoice,
          refreshed?.invoices,
          refreshedInvoice
        );
        const serverInvoice = resolved.serverInvoice;

        if (!resolved.confirmed) {
          setSelectedInvoice(serverInvoice);
          setInvoices((prev) => replaceInvoiceInList(prev, serverInvoice));
          setInvoiceNotice(null);
          setLoadError(
            `Cancellation was not confirmed. Invoice is still ${INV_STATUS_LABELS[serverInvoice.status].toLowerCase()}.`
          );
          return;
        }

        setInvoices((prev) => replaceInvoiceInList(prev, serverInvoice));
        setSelectedInvoice(serverInvoice);
        setInvoiceNotice(
          `${serverInvoice.invoiceNumber ?? 'Invoice'} was cancelled. Its number, historical details and audit history were retained.`
        );
        if (!refreshed) {
          setLoadError(
            'Invoice was cancelled, but the document list could not be refreshed.'
          );
        }
      }
    } catch (error) {
      // If refetch after a cancel response failed, sync from server when possible.
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not confirm invoice cancellation. Please refresh and try again.';
      setInvoiceNotice(null);
      setLoadError(message);
      await loadAll().catch(() => undefined);
    } finally {
      invoiceCancelInFlight.current = false;
    }
  }

  async function handleConvertQuotation(
    quotation: Quotation,
    placeOfSupply: string
  ) {
    if (saving || profileLoading || !businessProfile) return;
    setPlaceOfSupplyPickerVisible(false);
    setConversionQuotation(null);
    try {
      setSaving(true);
      const clientSnapshot =
        buildClientSnapshot(quotation.clientId ?? '', clients) ?? quotation.clientSnapshot;
      await convertQuotationWithBusinessProfile(
        quotation,
        clientSnapshot,
        placeOfSupply
      );
      await loadAll();
      setInvoiceMode('list');
      Alert.alert(
        'Draft created',
        'Invoice draft created from quotation. Review GST rates and place of supply before finalizing.',
        [{ text: 'OK' }]
      );
    } catch (error) {
      showInvoiceError('Could not convert quotation', error);
    } finally {
      setSaving(false);
    }
  }

  function openSettings() {
    router.push('/settings');
  }

  function showInvoiceError(title: string, error: unknown) {
    if (error instanceof InvoiceBusinessProfileRequiredError) {
      Alert.alert(
        'Business profile required',
        error.message,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: openSettings },
        ]
      );
      return;
    }

    Alert.alert(
      title,
      error instanceof InvoiceValidationError
        ? firstInvoiceFormError(error.fieldErrors) ?? error.message
        : error instanceof Error
          ? error.message
          : 'Please try again.'
    );
  }

  function goBackInvoice() {
    setInvoiceCancelConfirmation(INITIAL_INVOICE_CANCEL_CONFIRMATION_STATE);
    if (invoiceMode === 'edit') {
      setInvoiceMode('details');
    } else {
      setInvoiceNotice(null);
      setSelectedInvoice(null);
      setInvoiceMode('list');
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const screenStyle = [styles.screen];

  // ── Quotation sub-screens ─────────────────────────────────────────────────

  if (activeTab === 'quotations') {
    if (quotationMode === 'add') {
      return (
        <View style={screenStyle}>
          <View style={styles.content}>
            <QuotationForm
              clients={clients}
              saving={saving}
              errorMessage={quotationFormError}
              onSubmit={handleCreateQuotation}
              onCancel={goBackQuotation}
            />
          </View>
        </View>
      );
    }

    if (quotationMode === 'edit' && selectedQuotation) {
      const initialValues: QuotationFormData = {
        clientId: selectedQuotation.clientId ?? '',
        items: selectedQuotation.items.map((item) => ({
          description: item.description,
          quantity: String(item.quantity),
          unitRate: String(item.unitRate),
          discountPercent:
            item.discountPercent > 0 ? String(item.discountPercent) : '',
        })),
        notes: selectedQuotation.notes ?? '',
        discountPercent:
          selectedQuotation.discountPercent > 0
            ? String(selectedQuotation.discountPercent)
            : '',
      };
      return (
        <View style={screenStyle}>
          <View style={styles.content}>
            <QuotationForm
              initialValues={initialValues}
              clients={clients}
              isEditing
              saving={saving}
              errorMessage={quotationFormError}
              onSubmit={handleUpdateQuotation}
              onCancel={goBackQuotation}
            />
          </View>
        </View>
      );
    }

    if (quotationMode === 'details' && selectedQuotation) {
      return (
        <View style={screenStyle}>
          <ScrollView contentContainerStyle={styles.content}>
            <Pressable onPress={goBackQuotation} hitSlop={8}>
              <Text style={[styles.backLink, { color: theme.accent }]}>
                ← Quotations
              </Text>
            </Pressable>

            {quotationNotice ? (
              <View
                style={[
                  styles.notice,
                  {
                    backgroundColor: theme.successSoft,
                    borderColor: theme.success,
                  },
                ]}
              >
                <Text
                  accessibilityRole="text"
                  style={[styles.noticeText, { color: theme.success }]}
                >
                  {quotationNotice}
                </Text>
              </View>
            ) : null}

            {loadError ? (
              <Pressable onPress={() => void loadAll()}>
                <Text style={[styles.errorRetry, { color: theme.accent }]}>{loadError}</Text>
              </Pressable>
            ) : null}

            <View style={styles.detailHeader}>
              <View style={styles.detailHeaderMain}>
                <Text style={[styles.detailNumber, { color: theme.text }]}>
                  {selectedQuotation.quotationNumber}
                </Text>
                <StatusBadge
                  bg={Q_STATUS_COLORS[selectedQuotation.status].bg}
                  text={Q_STATUS_COLORS[selectedQuotation.status].text}
                  label={Q_STATUS_LABELS[selectedQuotation.status]}
                />
              </View>
              <Text style={[styles.detailDate, { color: theme.textSecondary }]}>
                Created {formatDate(selectedQuotation.createdAt)}
              </Text>
            </View>

            {selectedQuotation.clientSnapshot ? (
              <DetailCard theme={theme} title="Client">
                <Text style={[styles.detailPrimary, { color: theme.text }]}>
                  {selectedQuotation.clientSnapshot.name}
                </Text>
                {selectedQuotation.clientSnapshot.businessName ? (
                  <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                    {selectedQuotation.clientSnapshot.businessName}
                  </Text>
                ) : null}
                <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                  {selectedQuotation.clientSnapshot.phone}
                </Text>
              </DetailCard>
            ) : null}

            <DetailCard theme={theme} title="Line items">
              {selectedQuotation.items.map((item, i) => (
                <QLineItemRow
                  key={item.id}
                  item={item}
                  theme={theme}
                  isLast={i === selectedQuotation.items.length - 1}
                />
              ))}
            </DetailCard>

            <DetailCard theme={theme} title="Totals">
              <TotalRow label="Subtotal" value={formatINR(selectedQuotation.subtotal)} theme={theme} />
              {selectedQuotation.discountAmount > 0 ? (
                <TotalRow
                  label={`Discount (${selectedQuotation.discountPercent}%)`}
                  value={`−${formatINR(selectedQuotation.discountAmount)}`}
                  theme={theme}
                  muted
                />
              ) : null}
              <View style={[styles.totalsDivider, { backgroundColor: theme.border }]} />
              <TotalRow label="Grand total" value={formatINR(selectedQuotation.grandTotal)} theme={theme} bold />
            </DetailCard>

            {selectedQuotation.notes ? (
              <DetailCard theme={theme} title="Notes">
                <Text style={[styles.notesText, { color: theme.text }]}>
                  {selectedQuotation.notes}
                </Text>
              </DetailCard>
            ) : null}

            <View style={styles.detailActions}>
              <Text style={{ fontSize: 12, fontWeight: '600', marginBottom: 8, color: theme.textSecondary }}>PDF</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  disabled={pdfBusy !== null}
                  onPress={() => void handleQuotationPdf('preview')}
                  style={[styles.actionBtn, { flex: 1, backgroundColor: theme.accent, opacity: pdfBusy ? 0.7 : 1 }]}
                >
                  <Text style={styles.actionBtnTextPrimary}>{pdfBusy === 'preview' ? 'Working…' : 'Preview'}</Text>
                </Pressable>
                <Pressable
                  disabled={pdfBusy !== null}
                  onPress={() => void handleQuotationPdf('share')}
                  style={[styles.actionBtn, { flex: 1, borderWidth: 1, borderColor: theme.accent, opacity: pdfBusy ? 0.7 : 1 }]}
                >
                  <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>{pdfBusy === 'share' ? 'Working…' : 'Share'}</Text>
                </Pressable>
                <Pressable
                  disabled={pdfBusy !== null}
                  onPress={() => void handleQuotationPdf('save')}
                  style={[styles.actionBtn, { flex: 1, borderWidth: 1, borderColor: theme.accent, opacity: pdfBusy ? 0.7 : 1 }]}
                >
                  <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>{pdfBusy === 'save' ? 'Working…' : 'Save'}</Text>
                </Pressable>
              </View>

              {selectedQuotation.status === 'draft' ? (
                <>
                  <Pressable
                    onPress={handleFinalizeQuotation}
                    disabled={
                      saving ||
                      quotationFinalizationConfirmation.visible ||
                      quotationDeleteConfirmation.visible
                    }
                    style={[styles.actionBtn, { backgroundColor: theme.success }]}
                  >
                    <Text style={styles.actionBtnTextPrimary}>Finalize quotation</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setQuotationFormError(null);
                      setQuotationMode('edit');
                    }}
                    style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                  >
                    <Text style={styles.actionBtnTextPrimary}>Edit quotation</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleDeleteQuotation}
                    disabled={
                      quotationDeleteConfirmation.visible ||
                      quotationFinalizationConfirmation.visible
                    }
                    style={[styles.actionBtn, { borderWidth: 1, borderColor: theme.accent }]}
                  >
                    <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>
                      Delete draft
                    </Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          </ScrollView>
        <PdfPreviewModal
          visible={pdfPreview !== null}
          pdfUrl={pdfPreview?.url ?? null}
          title={pdfPreview?.title ?? 'Document Preview'}
          filename={pdfPreview?.filename ?? ''}
          theme={theme}
          busyAction={pdfBusy}
          onClose={closePdfPreview}
          onShare={() => {
            if (pdfPreview?.document === 'quotation') void handleQuotationPdf('share');
          }}
          onSave={() => {
            if (pdfPreview?.document === 'quotation') void handleQuotationPdf('save');
          }}
        />
        <ShareFallbackModal
          sharePayload={shareFallback}
          theme={theme}
          onClose={() => setShareFallback(null)}
          onDownloadPdf={() => {
            if (!shareFallback) return;
            const payload = shareFallback;
            setShareFallback(null);
            void runDocumentAction('save', {
              filename: payload.filename,
              title: payload.title,
              text: payload.text,
              pdfBytes: payload.pdfBytes ?? new Uint8Array(),
            });
          }}
        />
        <QuotationDeleteConfirmationModal
          quotationNumber={selectedQuotation.quotationNumber}
          theme={theme}
          confirmation={quotationDeleteConfirmation}
          onCancel={cancelDeleteQuotation}
          onConfirm={() => void confirmDeleteQuotation()}
        />
        <QuotationFinalizationConfirmationModal
          quotationNumber={selectedQuotation.quotationNumber}
          theme={theme}
          confirmation={quotationFinalizationConfirmation}
          onCancel={cancelFinalizeQuotation}
          onConfirm={() => void confirmFinalizeQuotation()}
        />
        </View>
      );
    }

    // Quotation list
    return (
      <View style={screenStyle}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <TabSwitcher active={activeTab} onSwitch={(tab) => router.setParams({ tab })} theme={theme} />

          <Text style={[styles.heading, { color: theme.text }]}>Quotations</Text>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            Estimates and proposals for your clients.
          </Text>

          {quotationNotice ? (
            <View
              style={[
                styles.notice,
                {
                  backgroundColor: theme.successSoft,
                  borderColor: theme.success,
                },
              ]}
            >
              <Text
                accessibilityRole="text"
                style={[styles.noticeText, { color: theme.success }]}
              >
                {quotationNotice}
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={openNewQuotation}
            style={[styles.addBtn, { backgroundColor: theme.accent }]}
          >
            <Text style={styles.addBtnText}>+ New quotation</Text>
          </Pressable>

          <TextInput
            value={quotationSearch}
            onChangeText={setQuotationSearch}
            placeholder="Search number, client or status…"
            placeholderTextColor={theme.placeholder}
            style={[styles.searchInput, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
          />

          {loadError ? (
            <Pressable onPress={() => void loadAll()}>
              <Text style={[styles.errorRetry, { color: theme.accent }]}>{loadError}</Text>
            </Pressable>
          ) : null}

          {loading ? (
            <ActivityIndicator color={theme.accent} style={styles.loader} />
          ) : filteredQuotations.length === 0 ? (
            <EmptyState
              isEmpty={quotations.length === 0}
              emptyTitle="No quotations yet"
              emptyDesc="Create your first quotation to send an estimate to a client."
              filteredTitle="No matching quotations"
              filteredDesc="Try a different number, client name or status."
              theme={theme}
            />
          ) : (
            <View style={styles.list}>
              {filteredQuotations.map((q) => (
                <Pressable
                  key={q.id}
                  onPress={() => {
                    setQuotationNotice(null);
                    setQuotationFormError(null);
                    setSelectedQuotation(q);
                    setQuotationMode('details');
                  }}
                  style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.cardMeta}>
                      <Text style={[styles.cardNumber, { color: theme.text }]}>
                        {q.quotationNumber}
                      </Text>
                      <StatusBadge
                        bg={Q_STATUS_COLORS[q.status].bg}
                        text={Q_STATUS_COLORS[q.status].text}
                        label={Q_STATUS_LABELS[q.status]}
                      />
                    </View>
                    <Text style={[styles.cardAmount, { color: theme.money }]}>
                      {formatINR(q.grandTotal)}
                    </Text>
                  </View>
                  <Text style={[styles.cardClient, { color: theme.textSecondary }]}>
                    {q.clientSnapshot?.businessName ?? q.clientSnapshot?.name ?? 'No client'}
                  </Text>
                  <Text style={[styles.cardDate, { color: theme.muted }]}>
                    {formatDate(q.createdAt)}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // ── Invoice sub-screens ───────────────────────────────────────────────────

  if (invoiceMode === 'add') {
    if (!profileAvailable || !businessProfile) {
      return (
        <View style={screenStyle}>
          <View style={styles.content}>
            <Pressable onPress={goBackInvoice} hitSlop={8}>
              <Text style={[styles.backLink, { color: theme.accent }]}>← Invoices</Text>
            </Pressable>
            <ProfileAccessNotice
              loading={profileLoading}
              error={profileError}
              onRetry={() => void loadBusinessProfile()}
              onSettings={openSettings}
              theme={theme}
            />
          </View>
        </View>
      );
    }

    return (
      <View style={screenStyle}>
        <View style={styles.content}>
          <InvoiceForm
            clients={clients}
            supplierSnapshot={supplierSnapshotFromBusinessProfile(businessProfile)}
            registrationStatus={businessProfile.registrationStatus}
            onSubmit={handleCreateInvoice}
            onCancel={goBackInvoice}
            submitLabel={saving ? 'Saving…' : 'Save invoice'}
          />
        </View>
      </View>
    );
  }

  if (invoiceMode === 'edit' && selectedInvoice) {
    if (!profileAvailable || !businessProfile) {
      return (
        <View style={screenStyle}>
          <View style={styles.content}>
            <Pressable onPress={goBackInvoice} hitSlop={8}>
              <Text style={[styles.backLink, { color: theme.accent }]}>← Invoice</Text>
            </Pressable>
            <ProfileAccessNotice
              loading={profileLoading}
              error={profileError}
              onRetry={() => void loadBusinessProfile()}
              onSettings={openSettings}
              theme={theme}
            />
          </View>
        </View>
      );
    }

    const editInitial: InvoiceFormData = {
      documentType: selectedInvoice.documentType,
      clientId: selectedInvoice.clientId ?? '',
      placeOfSupply: selectedInvoice.placeOfSupply,
      items: selectedInvoice.items.map((item) => ({
        description: item.description,
        hsnSac: item.hsnSac ?? '',
        quantity: String(item.quantity),
        unitRate: String(item.unitRate),
        discountPercent: item.discountPercent > 0 ? String(item.discountPercent) : '',
        supplyTreatment: item.supplyTreatment,
        gstRatePercent: String(item.gstRatePercent),
      })),
      notes: selectedInvoice.notes ?? '',
      terms: selectedInvoice.terms ?? '',
    };
    return (
      <View style={screenStyle}>
        <View style={styles.content}>
          <InvoiceForm
            initialValues={editInitial}
            clients={clients}
            supplierSnapshot={supplierSnapshotFromBusinessProfile(businessProfile)}
            registrationStatus={businessProfile.registrationStatus}
            onSubmit={handleUpdateInvoice}
            onCancel={goBackInvoice}
            submitLabel={saving ? 'Updating…' : 'Update invoice'}
          />
        </View>
      </View>
    );
  }

  if (invoiceMode === 'details' && selectedInvoice) {
    const inv = selectedInvoice;
    const isDraft = inv.status === 'draft';
    const isFinalized = inv.status === 'finalized';
    const isCancelled = inv.status === 'cancelled';
    const statusColors = INV_STATUS_COLORS[inv.status];
    const summary = inv.taxSummary;

    return (
      <InvoiceScreenLayout
        style={screenStyle}
        theme={theme}
        finalizationConfirmation={finalizationConfirmation}
        saving={saving}
        onCancelFinalization={cancelFinalizeInvoice}
        onConfirmFinalization={() => void confirmFinalizeInvoice()}
        deleteConfirmation={invoiceDeleteConfirmation}
        onCancelDelete={cancelDeleteInvoice}
        onConfirmDelete={() => void confirmDeleteInvoice()}
        cancelConfirmation={invoiceCancelConfirmation}
        cancelInvoiceNumber={inv.invoiceNumber}
        onCancelCancel={cancelCancelInvoice}
        onConfirmCancel={() => void confirmCancelInvoice()}
        deleteTitle={inv.status === 'cancelled' ? 'Delete cancelled invoice?' : 'Delete draft invoice?'}
        deleteMessage={
          inv.status === 'cancelled'
            ? `${inv.invoiceNumber ?? 'This cancelled invoice'} will be permanently deleted from your records. This action cannot be undone. The invoice number will not be reused.`
            : 'This draft invoice will be permanently deleted. This action cannot be undone.'
        }
        deleteConfirmLabel="Delete"
      >
        <ScrollView contentContainerStyle={styles.content}>
          <Pressable onPress={goBackInvoice} hitSlop={8}>
            <Text style={[styles.backLink, { color: theme.accent }]}>← Invoices</Text>
          </Pressable>

          {invoiceNotice ? (
            <View
              style={[
                styles.notice,
                {
                  backgroundColor: theme.successSoft,
                  borderColor: theme.success,
                },
              ]}
            >
              <Text
                accessibilityRole="text"
                style={[styles.noticeText, { color: theme.success }]}
              >
                {invoiceNotice}
              </Text>
            </View>
          ) : null}

          {loadError ? (
            <Pressable onPress={() => void loadAll()}>
              <Text style={[styles.errorRetry, { color: theme.accent }]}>{loadError}</Text>
            </Pressable>
          ) : null}

          {/* Header */}
          <View style={styles.detailHeader}>
            <View style={styles.detailHeaderMain}>
              <Text style={[styles.detailNumber, { color: theme.text }]}>
                {inv.invoiceNumber ?? 'Draft'}
              </Text>
              <StatusBadge
                bg={statusColors.bg}
                text={statusColors.text}
                label={INV_STATUS_LABELS[inv.status]}
              />
            </View>
            <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
              {DOC_TYPE_LABELS[inv.documentType]}
            </Text>
            <Text style={[styles.detailDate, { color: theme.textSecondary }]}>
              Created {formatDate(inv.createdAt)}
            </Text>
            {inv.finalizedAt ? (
              <Text style={[styles.detailDate, { color: theme.textSecondary }]}>
                Finalized {formatDate(inv.finalizedAt)}
              </Text>
            ) : null}
            {inv.cancelledAt ? (
              <Text style={[styles.detailDate, { color: theme.textSecondary }]}>
                Cancelled {formatDate(inv.cancelledAt)}
              </Text>
            ) : null}
            {inv.sourceQuotationId ? (
              <Text style={[styles.detailDate, { color: theme.muted }]}>
                Converted from quotation
              </Text>
            ) : null}
          </View>

          <DetailCard theme={theme} title="Supplier">
            <Text style={[styles.detailPrimary, { color: theme.text }]}>
              {inv.supplierSnapshot.name}
            </Text>
            {inv.supplierSnapshot.businessName ? (
              <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                {inv.supplierSnapshot.businessName}
              </Text>
            ) : null}
            {inv.supplierSnapshot.gstin ? (
              <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                GSTIN: {inv.supplierSnapshot.gstin}
              </Text>
            ) : null}
            {inv.supplierSnapshot.address ? (
              <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                {inv.supplierSnapshot.address}
              </Text>
            ) : null}
            {inv.supplierSnapshot.stateCode ? (
              <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                State code: {inv.supplierSnapshot.stateCode}
              </Text>
            ) : null}
          </DetailCard>

          {/* Client */}
          {inv.clientSnapshot ? (
            <DetailCard theme={theme} title="Client">
              <Text style={[styles.detailPrimary, { color: theme.text }]}>
                {inv.clientSnapshot.name}
              </Text>
              {inv.clientSnapshot.businessName ? (
                <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                  {inv.clientSnapshot.businessName}
                </Text>
              ) : null}
              {inv.clientSnapshot.gstin ? (
                <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                  GSTIN: {inv.clientSnapshot.gstin}
                </Text>
              ) : null}
            </DetailCard>
          ) : null}

          {/* Supply info */}
          <DetailCard theme={theme} title="Supply details">
            <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
              Place of supply: {inv.placeOfSupply}
            </Text>
            <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
              {inv.isInterState ? 'Inter-state — IGST' : 'Intra-state — CGST + SGST'}
            </Text>
            {inv.financialYear ? (
              <Text style={[styles.detailSecondary, { color: theme.textSecondary }]}>
                Financial year: {inv.financialYear}
              </Text>
            ) : null}
          </DetailCard>

          {/* Line items */}
          <DetailCard theme={theme} title="Line items">
            {inv.items.map((item, i) => (
              <InvLineItemRow
                key={item.id}
                item={item}
                isInterState={inv.isInterState}
                theme={theme}
                isLast={i === inv.items.length - 1}
              />
            ))}
          </DetailCard>

          {/* Tax breakdown */}
          <DetailCard theme={theme} title="Tax breakdown">
            <TotalRow label="Taxable value" value={formatINR(summary.taxableTotal)} theme={theme} />
            {inv.isInterState ? (
              <TotalRow label="IGST" value={formatINR(summary.totalIgst)} theme={theme} />
            ) : (
              <>
                <TotalRow label="CGST" value={formatINR(summary.totalCgst)} theme={theme} />
                <TotalRow label="SGST" value={formatINR(summary.totalSgst)} theme={theme} />
              </>
            )}
            <View style={[styles.totalsDivider, { backgroundColor: theme.border }]} />
            <TotalRow label="Grand total" value={formatINR(summary.grandTotal)} theme={theme} bold />
          </DetailCard>

          {/* Notes / Terms */}
          {inv.notes ? (
            <DetailCard theme={theme} title="Notes">
              <Text style={[styles.notesText, { color: theme.text }]}>{inv.notes}</Text>
            </DetailCard>
          ) : null}
          {inv.terms ? (
            <DetailCard theme={theme} title="Terms & conditions">
              <Text style={[styles.notesText, { color: theme.text }]}>{inv.terms}</Text>
            </DetailCard>
          ) : null}

          {/* Disclaimer */}
          <View style={[styles.disclaimer, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <Text style={[styles.disclaimerText, { color: theme.muted }]}>
              {isDraft
                ? 'Draft invoice. Finalize to assign a sequential invoice number. Verify GST treatment with a qualified tax professional before filing.'
                : 'Sequential invoice number assigned on finalization. Verify GST treatment with a qualified tax professional before statutory filing.'}
            </Text>
          </View>

          {!profileAvailable ? (
            <ProfileAccessNotice
              loading={profileLoading}
              error={profileError}
              onRetry={() => void loadBusinessProfile()}
              onSettings={openSettings}
              theme={theme}
            />
          ) : null}

          {/* Actions */}
          <View style={styles.detailActions}>
            <Text style={{ fontSize: 12, fontWeight: '600', marginBottom: 8, color: theme.textSecondary }}>
              {isDraft ? 'Draft Invoice Actions' : 'Document Actions'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable disabled={pdfBusy !== null} onPress={() => void handleInvoicePdf('preview')} style={[styles.actionBtn, { flex: 1, backgroundColor: theme.accent, opacity: pdfBusy ? 0.7 : 1 }]}>
                <Text style={styles.actionBtnTextPrimary}>{pdfBusy === 'preview' ? 'Working…' : 'Preview'}</Text>
              </Pressable>
              <Pressable disabled={pdfBusy !== null} onPress={() => void handleInvoicePdf('share')} style={[styles.actionBtn, { flex: 1, borderWidth: 1, borderColor: theme.accent, opacity: pdfBusy ? 0.7 : 1 }]}>
                <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>{pdfBusy === 'share' ? 'Working…' : 'Share'}</Text>
              </Pressable>
              <Pressable disabled={pdfBusy !== null} onPress={() => void handleInvoicePdf('save')} style={[styles.actionBtn, { flex: 1, borderWidth: 1, borderColor: theme.accent, opacity: pdfBusy ? 0.7 : 1 }]}>
                <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>{pdfBusy === 'save' ? 'Working…' : 'Save'}</Text>
              </Pressable>
            </View>
            {isDraft ? (
              <>
                {profileAvailable ? (
                  <Pressable
                    onPress={() => setInvoiceMode('edit')}
                    style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                  >
                    <Text style={styles.actionBtnTextPrimary}>Edit invoice</Text>
                  </Pressable>
                ) : null}
                {profileAvailable ? (
                  <Pressable
                    onPress={handleFinalizeInvoice}
                    style={[styles.actionBtn, { backgroundColor: theme.success }]}
                  >
                    <Text style={styles.actionBtnTextPrimary}>Finalize &amp; number</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={handleDeleteInvoice}
                  style={[styles.actionBtn, { borderWidth: 1, borderColor: theme.accent }]}
                >
                  <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>
                    Delete draft
                  </Text>
                </Pressable>
              </>
            ) : null}
            {isFinalized ? (
              <Pressable
                onPress={handleCancelInvoice}
                disabled={invoiceCancelConfirmation.visible || invoiceCancelConfirmation.submitting}
                style={[
                  styles.actionBtn,
                  {
                    borderWidth: 1,
                    borderColor: theme.accent,
                    opacity: invoiceCancelConfirmation.visible ? 0.6 : 1,
                  },
                ]}
              >
                <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>
                  Cancel invoice
                </Text>
              </Pressable>
            ) : null}
            {isCancelled ? (
              <Pressable
                onPress={handleDeleteInvoice}
                disabled={invoiceDeleteConfirmation.visible || invoiceDeleteConfirmation.submitting}
                style={[
                  styles.actionBtn,
                  {
                    borderWidth: 1,
                    borderColor: theme.accent,
                    opacity: invoiceDeleteConfirmation.visible ? 0.6 : 1,
                  },
                ]}
              >
                <Text style={[styles.actionBtnTextOutline, { color: theme.accent }]}>
                  Delete cancelled invoice
                </Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
        <PdfPreviewModal
          visible={pdfPreview !== null}
          pdfUrl={pdfPreview?.url ?? null}
          title={pdfPreview?.title ?? 'Document Preview'}
          filename={pdfPreview?.filename ?? ''}
          theme={theme}
          busyAction={pdfBusy}
          onClose={closePdfPreview}
          onShare={() => {
            if (pdfPreview?.document === 'invoice') void handleInvoicePdf('share');
          }}
          onSave={() => {
            if (pdfPreview?.document === 'invoice') void handleInvoicePdf('save');
          }}
        />
        <ShareFallbackModal
          sharePayload={shareFallback}
          theme={theme}
          onClose={() => setShareFallback(null)}
          onDownloadPdf={() => {
            if (!shareFallback) return;
            const payload = shareFallback;
            setShareFallback(null);
            void runDocumentAction('save', {
              filename: payload.filename,
              title: payload.title,
              text: payload.text,
              pdfBytes: payload.pdfBytes ?? new Uint8Array(),
            });
          }}
        />
      </InvoiceScreenLayout>
    );
  }

  // ── Invoice list ──────────────────────────────────────────────────────────

  return (
    <InvoiceScreenLayout
      style={screenStyle}
      theme={theme}
      finalizationConfirmation={finalizationConfirmation}
      saving={saving}
      onCancelFinalization={cancelFinalizeInvoice}
      onConfirmFinalization={() => void confirmFinalizeInvoice()}
      deleteConfirmation={invoiceDeleteConfirmation}
      deleteTitle={selectedInvoice?.status === 'cancelled' ? 'Delete cancelled invoice?' : 'Delete draft invoice?'}
      deleteMessage={
        selectedInvoice?.status === 'cancelled'
          ? `${selectedInvoice.invoiceNumber ?? 'This cancelled invoice'} will be permanently deleted from your records. This action cannot be undone. The invoice number will not be reused.`
          : 'This draft invoice will be permanently deleted. This action cannot be undone.'
      }
      deleteConfirmLabel="Delete"
      onCancelDelete={cancelDeleteInvoice}
      onConfirmDelete={() => void confirmDeleteInvoice()}
      cancelConfirmation={invoiceCancelConfirmation}
      cancelInvoiceNumber={selectedInvoice?.invoiceNumber}
      onCancelCancel={cancelCancelInvoice}
      onConfirmCancel={() => void confirmCancelInvoice()}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <TabSwitcher active={activeTab} onSwitch={(tab) => router.setParams({ tab })} theme={theme} />

        <Text style={[styles.heading, { color: theme.text }]}>Invoices</Text>
        <Text style={[styles.description, { color: theme.textSecondary }]}>
          GST invoices for your clients.
        </Text>

        {!profileAvailable ? (
          <ProfileAccessNotice
            loading={profileLoading}
            error={profileError}
            onRetry={() => void loadBusinessProfile()}
            onSettings={openSettings}
            theme={theme}
          />
        ) : null}

        <View style={styles.addRow}>
          <Pressable
            onPress={() => setInvoiceMode('add')}
            disabled={saving || !profileAvailable}
            accessibilityState={{ disabled: saving || !profileAvailable }}
            style={[styles.addBtn, styles.addBtnFlex, { backgroundColor: theme.accent }]}
          >
            <Text style={styles.addBtnText}>+ New invoice</Text>
          </Pressable>
          <Pressable
            onPress={() => setConvertPickerVisible(true)}
            disabled={saving || !profileAvailable}
            accessibilityState={{ disabled: saving || !profileAvailable }}
            style={[
              styles.addBtn,
              styles.addBtnFlex,
              { borderWidth: 1, borderColor: theme.accent, backgroundColor: 'transparent' },
            ]}
          >
            <Text style={[styles.addBtnText, { color: theme.accent }]}>
              Convert quotation
            </Text>
          </Pressable>
        </View>

        <TextInput
          value={invoiceSearch}
          onChangeText={setInvoiceSearch}
          placeholder="Search number, client or status…"
          placeholderTextColor={theme.placeholder}
          style={[styles.searchInput, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
        />

        {loadError ? (
          <Pressable onPress={() => void loadAll()}>
            <Text style={[styles.errorRetry, { color: theme.accent }]}>{loadError}</Text>
          </Pressable>
        ) : null}

        {loading ? (
          <ActivityIndicator color={theme.accent} style={styles.loader} />
        ) : filteredInvoices.length === 0 ? (
          <EmptyState
            isEmpty={invoices.length === 0}
            emptyTitle="No invoices yet"
            emptyDesc="Create your first invoice or convert a quotation."
            filteredTitle="No matching invoices"
            filteredDesc="Try a different number, client name, or status."
            theme={theme}
          />
        ) : (
          <View style={styles.list}>
            {filteredInvoices.map((inv) => {
              const statusColors = INV_STATUS_COLORS[inv.status];
              const clientLabel =
                inv.clientSnapshot?.businessName ??
                inv.clientSnapshot?.name ??
                'No client';
              return (
                <Pressable
                  key={inv.id}
                  onPress={() => {
                    setInvoiceNotice(null);
                    setSelectedInvoice(inv);
                    setInvoiceMode('details');
                  }}
                  style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.cardMeta}>
                      <Text style={[styles.cardNumber, { color: theme.text }]}>
                        {inv.invoiceNumber ?? 'Draft'}
                      </Text>
                      <StatusBadge
                        bg={statusColors.bg}
                        text={statusColors.text}
                        label={INV_STATUS_LABELS[inv.status]}
                      />
                    </View>
                    <Text style={[styles.cardAmount, { color: theme.money }]}>
                      {formatINR(inv.taxSummary.grandTotal)}
                    </Text>
                  </View>
                  <Text style={[styles.cardClient, { color: theme.textSecondary }]}>
                    {clientLabel}
                  </Text>
                  <Text style={[styles.cardDate, { color: theme.muted }]}>
                    {DOC_TYPE_LABELS[inv.documentType]} · {formatDate(inv.createdAt)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Convert-from-quotation picker */}
      <Modal
        visible={convertPickerVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setConvertPickerVisible(false)}
      >
        <View style={[styles.modalContainer, { backgroundColor: theme.background }]}>
          <View style={[styles.pickerHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.pickerTitle, { color: theme.text }]}>
              Select quotation to convert
            </Text>
            <Pressable onPress={() => setConvertPickerVisible(false)} hitSlop={8}>
              <Text style={[styles.pickerClose, { color: theme.accent }]}>Cancel</Text>
            </Pressable>
          </View>
          {quotations.length === 0 ? (
            <View style={styles.pickerEmpty}>
              <Text style={[styles.pickerEmptyText, { color: theme.textSecondary }]}>
                No quotations available to convert.
              </Text>
            </View>
          ) : (
            <ScrollView>
              {quotations.map((q) => (
                <Pressable
                  key={q.id}
                  disabled={saving || !profileAvailable}
                  onPress={() => {
                    if (!profileAvailable) return;
                    setConversionQuotation(q);
                    setConvertPickerVisible(false);
                    setPlaceOfSupplyPickerVisible(true);
                  }}
                  style={[styles.pickerRow, { borderBottomColor: theme.border }]}
                >
                  <View style={styles.pickerRowMain}>
                    <Text style={[styles.pickerRowNumber, { color: theme.text }]}>
                      {q.quotationNumber}
                    </Text>
                    <Text style={[styles.pickerRowAmount, { color: theme.money }]}>
                      {formatINR(q.grandTotal)}
                    </Text>
                  </View>
                  <Text style={[styles.pickerRowMeta, { color: theme.textSecondary }]}>
                    {q.clientSnapshot?.name ?? 'No client'} · {Q_STATUS_LABELS[q.status]}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>

      <Modal
        visible={placeOfSupplyPickerVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setPlaceOfSupplyPickerVisible(false);
          setConversionQuotation(null);
        }}
      >
        <View style={[styles.modalContainer, { backgroundColor: theme.background }]}>
          <View style={[styles.pickerHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.pickerTitle, { color: theme.text }]}>
              Confirm place of supply
            </Text>
            <Pressable
              onPress={() => {
                setPlaceOfSupplyPickerVisible(false);
                setConversionQuotation(null);
              }}
              hitSlop={8}
            >
              <Text style={[styles.pickerClose, { color: theme.accent }]}>Cancel</Text>
            </Pressable>
          </View>
          <Text style={[styles.placeOfSupplyHelp, { color: theme.textSecondary }]}>
            Select the place of supply for this invoice. It is not inferred from the quotation address.
          </Text>
          <ScrollView>
            {INDIA_STATE_CODES.map((state) => (
              <Pressable
                key={state.code}
                disabled={saving || !profileAvailable || !conversionQuotation}
                onPress={() => {
                  if (conversionQuotation) {
                    void handleConvertQuotation(conversionQuotation, state.code);
                  }
                }}
                style={[styles.pickerRow, { borderBottomColor: theme.border }]}
              >
                <Text style={[styles.pickerRowMeta, { color: theme.text }]}>
                  {state.code} · {state.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </InvoiceScreenLayout>
  );
}

// ── Pure sub-components ───────────────────────────────────────────────────────

function TabSwitcher({
  active,
  onSwitch,
  theme,
}: {
  active: DocTab;
  onSwitch: (tab: DocTab) => void;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  const reducedMotion = useReducedMotion();
  const [layouts, setLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);

  useEffect(() => {
    const layout = layouts[active];
    if (!layout) return;
    if (reducedMotion) {
      indicatorX.value = layout.x;
      indicatorWidth.value = layout.width;
      indicatorOpacity.value = 1;
      return;
    }
    if (indicatorOpacity.value === 0) {
      indicatorX.value = layout.x;
      indicatorWidth.value = layout.width;
      indicatorOpacity.value = withTiming(1, { duration: 150 });
      return;
    }
    const spring = { damping: 22, stiffness: 220, mass: 0.9 };
    indicatorX.value = withSpring(layout.x, spring);
    indicatorWidth.value = withSpring(layout.width, spring);
  }, [active, indicatorOpacity, indicatorWidth, indicatorX, layouts, reducedMotion]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    width: indicatorWidth.value,
    opacity: indicatorOpacity.value,
  }));

  return (
    <View style={[styles.tabBar, { borderBottomColor: theme.border }]}>
      {(['quotations', 'invoices'] as DocTab[]).map((tab) => {
        const isActive = active === tab;
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            aria-selected={isActive}
            onPress={() => onSwitch(tab)}
            onLayout={(e: LayoutChangeEvent) => {
              const { x, width } = e.nativeEvent.layout;
              setLayouts((prev) => {
                const cur = prev[tab];
                if (cur && cur.x === x && cur.width === width) return prev;
                return { ...prev, [tab]: { x, width } };
              });
            }}
            style={styles.tabItem}
          >
            <Text
              style={[
                styles.tabLabel,
                { color: isActive ? theme.accent : theme.textSecondary },
              ]}
            >
              {tab === 'quotations' ? 'Quotations' : 'Invoices'}
            </Text>
          </Pressable>
        );
      })}
      <Animated.View
        pointerEvents="none"
        style={[styles.tabIndicator, { backgroundColor: theme.accent }, indicatorStyle]}
      />
    </View>
  );
}

function StatusBadge({
  bg,
  text,
  label,
}: {
  bg: string;
  text: string;
  label: string;
}) {
  return (
    <View style={[styles.statusBadge, { backgroundColor: bg }]}>
      <Text style={[styles.statusText, { color: text }]}>{label}</Text>
    </View>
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
          { backgroundColor: theme.backgroundElement, borderColor: theme.border },
        ]}
      >
        {children}
      </View>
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

function QLineItemRow({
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
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
      ]}
    >
      <View style={styles.lineItemMain}>
        <Text style={[styles.lineItemDesc, { color: theme.text }]}>{item.description}</Text>
        <Text style={[styles.lineItemTotal, { color: theme.money }]}>{formatINR(item.total)}</Text>
      </View>
      <Text style={[styles.lineItemMeta, { color: theme.textSecondary }]}>
        {item.quantity} × <Text style={{ color: theme.money }}>{formatINR(item.unitRate)}</Text>
        {item.discountPercent > 0 ? ` − ${item.discountPercent}%` : ''}
      </Text>
    </View>
  );
}

function InvLineItemRow({
  item,
  isInterState,
  theme,
  isLast,
}: {
  item: Invoice['items'][number];
  isInterState: boolean;
  theme: (typeof Colors)[keyof typeof Colors];
  isLast: boolean;
}) {
  return (
    <View
      style={[
        styles.lineItem,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
      ]}
    >
      <View style={styles.lineItemMain}>
        <Text style={[styles.lineItemDesc, { color: theme.text }]}>{item.description}</Text>
        <Text style={[styles.lineItemTotal, { color: theme.money }]}>{formatINR(item.lineTotal)}</Text>
      </View>
      <Text style={[styles.lineItemMeta, { color: theme.textSecondary }]}>
        {item.quantity} × <Text style={{ color: theme.money }}>{formatINR(item.unitRate)}</Text>
        {item.discountPercent > 0 ? ` − ${item.discountPercent}%` : ''}
        {item.supplyTreatment === 'taxable'
          ? isInterState
            ? ` · IGST ${item.gstRatePercent}%`
            : ` · CGST ${item.gstRatePercent / 2}% + SGST ${item.gstRatePercent / 2}%`
          : ` · ${item.supplyTreatment === 'exempt' ? 'Exempt' : 'Non-GST'}`}
        {item.hsnSac ? ` · ${item.hsnSac}` : ''}
      </Text>
    </View>
  );
}

function EmptyState({
  isEmpty,
  emptyTitle,
  emptyDesc,
  filteredTitle,
  filteredDesc,
  theme,
}: {
  isEmpty: boolean;
  emptyTitle: string;
  emptyDesc: string;
  filteredTitle: string;
  filteredDesc: string;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <View style={[styles.emptyCard, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <Text style={[styles.emptyTitle, { color: theme.text }]}>
        {isEmpty ? emptyTitle : filteredTitle}
      </Text>
      <Text style={[styles.emptyDescription, { color: theme.textSecondary }]}>
        {isEmpty ? emptyDesc : filteredDesc}
      </Text>
    </View>
  );
}

function ProfileAccessNotice({
  loading,
  error,
  onRetry,
  onSettings,
  theme,
}: {
  loading: boolean;
  error: string;
  onRetry: () => void;
  onSettings: () => void;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  const title = loading
    ? 'Loading business profile…'
    : error
      ? 'Could not load business profile'
      : 'Business profile required';
  const description = loading
    ? 'Invoice actions will be available when profile loading completes.'
    : error
      ? error
      : 'Complete Settings → Business Profile before creating or editing invoices, finalizing invoices, or converting a quotation.';

  return (
    <View
      style={[
        styles.profileNotice,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
    >
      <Text style={[styles.profileNoticeTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.profileNoticeText, { color: theme.textSecondary }]}>
        {description}
      </Text>
      {loading ? <ActivityIndicator color={theme.accent} /> : null}
      {error && !loading ? (
        <Pressable onPress={onRetry} hitSlop={8}>
          <Text style={[styles.profileNoticeAction, { color: theme.accent }]}>
            Retry loading
          </Text>
        </Pressable>
      ) : null}
      <Pressable onPress={onSettings} hitSlop={8}>
        <Text style={[styles.profileNoticeAction, { color: theme.accent }]}>
          Open Settings → Business Profile
        </Text>
      </Pressable>
    </View>
  );
}

// ── Utilities ──────────────────────────────────────────────────────────────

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

/** Keeps the stored snapshot when the linked client has since been deleted. */
function snapshotForEdit(
  clientId: string,
  clients: Client[],
  existing: Pick<Quotation, 'clientId' | 'clientSnapshot'>
) {
  if (!clientId && !existing.clientId) return existing.clientSnapshot;
  return buildClientSnapshot(clientId, clients);
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

// ── Styles ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: Spacing.three,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six,
    flexGrow: 1,
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.four,
    position: 'relative',
  },
  tabItem: {
    flex: 1,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
  },
  tabIndicator: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  tabLabel: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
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
  notice: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    marginBottom: Spacing.three,
  },
  noticeText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
  },
  addRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginBottom: Spacing.three,
  },
  addBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.three,
    borderRadius: 14,
  },
  addBtnFlex: {
    flex: 1,
    marginBottom: 0,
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
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginBottom: Spacing.four,
    borderRadius: 14,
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
    padding: Spacing.three,
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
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
    padding: Spacing.four,
    alignItems: 'center',
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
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
    marginTop: 2,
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
    padding: Spacing.three,
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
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
  disclaimer: {
    borderWidth: 1,
    borderRadius: 6,
    padding: Spacing.two,
    marginBottom: Spacing.three,
  },
  disclaimerText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 18,
  },
  profileNotice: {
    borderWidth: 1,
    padding: Spacing.three,
    marginBottom: Spacing.three,
    gap: Spacing.two,
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
  },
  profileNoticeTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  profileNoticeText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
  },
  profileNoticeAction: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  placeOfSupplyHelp: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 21,
    padding: Spacing.three,
  },
  detailActions: {
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  actionBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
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
  modalContainer: {
    flex: 1,
  },
  pickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickerTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '700',
  },
  pickerClose: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
  },
  pickerEmpty: {
    padding: Spacing.five,
    alignItems: 'center',
  },
  pickerEmptyText: {
    fontFamily: Fonts.sans,
    fontSize: 15,
  },
  pickerRow: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickerRowMain: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.one,
  },
  pickerRowNumber: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  pickerRowAmount: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
  },
  pickerRowMeta: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
});
