import { getInvoices } from '@/features/invoices/invoice-storage';
import type { Invoice, InvoiceDocumentType, InvoiceStatus } from '@/features/invoices/types';
import { getQuotations } from '@/features/quotations/quotation-storage';
import type { Quotation, QuotationStatus } from '@/features/quotations/types';

export type RecentDocumentKind = 'quotation' | 'invoice';
export type RecentDocumentTab = 'quotations' | 'invoices';

export type RecentDocument = {
  id: string;
  kind: RecentDocumentKind;
  tab: RecentDocumentTab;
  kindLabel: string;
  documentTypeLabel: string;
  documentNumber: string;
  status: QuotationStatus | InvoiceStatus;
  statusLabel: string;
  customerName: string;
  total: number;
  activityAt: string;
  createdAt: string;
  updatedAt: string;
};

const QUOTATION_STATUS_LABELS: Record<QuotationStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
};

const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  finalized: 'Finalized',
  cancelled: 'Cancelled',
};

const INVOICE_TYPE_LABELS: Record<InvoiceDocumentType, string> = {
  tax_invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  non_gst_invoice: 'Non-GST Invoice',
};

function parseTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function activityTimestamp(createdAt: string, updatedAt: string): string {
  const created = parseTimestamp(createdAt);
  const updated = parseTimestamp(updatedAt);
  if (updated >= created && updated > 0) return updatedAt;
  if (created > 0) return createdAt;
  return updatedAt || createdAt;
}

function snapshotCustomerName(
  snapshot: { name: string; businessName: string | null } | null | undefined
): string {
  const businessName = snapshot?.businessName?.trim();
  if (businessName) return businessName;
  const name = snapshot?.name?.trim();
  if (name) return name;
  return 'No client';
}

function mapQuotation(quotation: Quotation): RecentDocument {
  const activityAt = activityTimestamp(quotation.createdAt, quotation.updatedAt);
  return {
    id: quotation.id,
    kind: 'quotation',
    tab: 'quotations',
    kindLabel: 'Quotation',
    documentTypeLabel: 'Quotation',
    documentNumber: quotation.quotationNumber,
    status: quotation.status,
    statusLabel: QUOTATION_STATUS_LABELS[quotation.status],
    customerName: snapshotCustomerName(quotation.clientSnapshot),
    total: quotation.grandTotal,
    activityAt,
    createdAt: quotation.createdAt,
    updatedAt: quotation.updatedAt,
  };
}

function mapInvoice(invoice: Invoice): RecentDocument {
  const activityAt = activityTimestamp(invoice.createdAt, invoice.updatedAt);
  return {
    id: invoice.id,
    kind: 'invoice',
    tab: 'invoices',
    kindLabel: 'Invoice',
    documentTypeLabel: INVOICE_TYPE_LABELS[invoice.documentType],
    documentNumber: invoice.invoiceNumber ?? 'Draft',
    status: invoice.status,
    statusLabel: INVOICE_STATUS_LABELS[invoice.status],
    customerName: snapshotCustomerName(invoice.clientSnapshot),
    total: invoice.taxSummary?.grandTotal ?? 0,
    activityAt,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
  };
}

export function buildRecentDocuments(
  quotations: Quotation[],
  invoices: Invoice[],
  limit = 5
): RecentDocument[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 5;
  if (safeLimit === 0) return [];

  return [...quotations.map(mapQuotation), ...invoices.map(mapInvoice)]
    .sort((left, right) => {
      const activityDelta =
        parseTimestamp(right.activityAt) - parseTimestamp(left.activityAt);
      if (activityDelta !== 0) return activityDelta;
      const createdDelta =
        parseTimestamp(right.createdAt) - parseTimestamp(left.createdAt);
      if (createdDelta !== 0) return createdDelta;
      return left.documentNumber.localeCompare(right.documentNumber);
    })
    .slice(0, safeLimit);
}

export async function loadRecentDocuments(limit = 5): Promise<RecentDocument[]> {
  const [quotations, invoices] = await Promise.all([
    getQuotations(),
    getInvoices(),
  ]);
  return buildRecentDocuments(quotations, invoices, limit);
}

export function getRecentDocumentsErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return 'Could not load recent documents. Tap to retry.';
}

export function formatRecentDocumentDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
