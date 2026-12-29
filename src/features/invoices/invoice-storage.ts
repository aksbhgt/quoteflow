import * as Crypto from 'expo-crypto';

import { authenticatedApiRequest, ApiRequestError } from '../auth/api-client';
import { retrySafeCreate } from '../auth/retry-safe-create';
import type { ClientSnapshot, Quotation } from '../quotations/types';
import { calcInvoiceItem, calcInvoiceTotals, determineIsInterState } from './gst-calculations';
import type {
  GSTRegistrationStatus,
  Invoice,
  InvoiceFormData,
  SupplierSnapshot,
} from './types';
import { isInvoiceFormValid, permittedDocumentTypes, validateInvoiceForm } from './validation';

export class InvoiceValidationError extends Error {
  constructor(public readonly fieldErrors: ReturnType<typeof validateInvoiceForm>) {
    super('Invoice data is invalid.');
    this.name = 'InvoiceValidationError';
  }
}
export class InvoiceNotFoundError extends Error {
  constructor(id: string) { super(`Invoice not found: ${id}`); this.name = 'InvoiceNotFoundError'; }
}
export class InvoiceImmutableError extends Error {
  constructor(id: string, status: string) { super(`Invoice ${id} has status '${status}' and cannot be edited or deleted.`); this.name = 'InvoiceImmutableError'; }
}
export class InvoiceCancelledError extends Error {
  constructor(id: string) { super(`Invoice ${id} is already cancelled.`); this.name = 'InvoiceCancelledError'; }
}
export class InvoiceSequenceCorruptionError extends Error {
  constructor() { super('Invoice sequence storage is corrupted.'); this.name = 'InvoiceSequenceCorruptionError'; }
}
export class InvoiceSequenceExhaustedError extends Error {
  constructor() { super('Invoice sequence has reached the maximum safe integer.'); this.name = 'InvoiceSequenceExhaustedError'; }
}

export function getFinancialYear(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function formatInvoiceNumber(fy: string, sequence: number): string {
  return `INV-${fy}-${String(sequence).padStart(4, '0')}`;
}

type ApiInvoice = {
  id: string;
  invoice_number: string | null;
  financial_year: string | null;
  status: Invoice['status'];
  document_type: Invoice['documentType'];
  supplier_snapshot: SupplierSnapshot;
  client_id: string | null;
  client_snapshot: ClientSnapshot | null;
  place_of_supply: string;
  is_inter_state: boolean;
  items: Invoice['items'];
  tax_summary: Invoice['taxSummary'];
  notes: string | null;
  terms: string | null;
  source_quotation_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
  cancelled_at: string | null;
};

function mapInvoice(doc: ApiInvoice): Invoice {
  return {
    id: doc.id,
    invoiceNumber: doc.invoice_number,
    financialYear: doc.financial_year,
    status: doc.status,
    documentType: doc.document_type,
    supplierSnapshot: doc.supplier_snapshot,
    clientId: doc.client_id,
    clientSnapshot: doc.client_snapshot,
    placeOfSupply: doc.place_of_supply,
    isInterState: doc.is_inter_state,
    items: doc.items,
    taxSummary: doc.tax_summary,
    notes: doc.notes,
    terms: doc.terms,
    sourceQuotationId: doc.source_quotation_id,
    version: doc.version,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
    finalizedAt: doc.finalized_at,
    cancelledAt: doc.cancelled_at,
  };
}

function buildComputed(data: InvoiceFormData, supplierSnapshot: SupplierSnapshot) {
  const isInterState = determineIsInterState(supplierSnapshot.stateCode, data.placeOfSupply);
  const items = data.items.map((item, index) => calcInvoiceItem(item, isInterState, `${Date.now()}-${index}`));
  const taxSummary = calcInvoiceTotals(items);
  return { isInterState, items, taxSummary };
}

function buildPayload(
  data: InvoiceFormData,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  sourceQuotationId: string | null,
  registrationStatus: GSTRegistrationStatus
) {
  const errors = validateInvoiceForm(data, registrationStatus, supplierSnapshot);
  if (!isInvoiceFormValid(errors)) throw new InvoiceValidationError(errors);
  const { isInterState, items, taxSummary } = buildComputed(data, supplierSnapshot);
  return {
    document_type: data.documentType,
    client_id: data.clientId || null,
    client_snapshot: clientSnapshot,
    supplier_snapshot: supplierSnapshot,
    place_of_supply: data.placeOfSupply,
    is_inter_state: isInterState,
    items: data.items.map((item) => ({
      description: item.description.trim(),
      hsn_sac: item.hsnSac.trim() || null,
      quantity: parseFloat(item.quantity) || 0,
      unit_rate: parseFloat(item.unitRate) || 0,
      discount_percent: parseFloat(item.discountPercent) || 0,
      supply_treatment: item.supplyTreatment,
      gst_rate_percent: item.supplyTreatment === 'taxable' ? (parseFloat(item.gstRatePercent) || 0) : 0,
    })),
    notes: data.notes.trim() || null,
    terms: data.terms.trim() || null,
    source_quotation_id: sourceQuotationId,
    tax_summary: taxSummary,
    computed_items: items,
  };
}

function mapError(error: unknown, id?: string): unknown {
  if (error instanceof ApiRequestError) {
    if (error.status === 404) return new InvoiceNotFoundError(id ?? 'unknown');
    if (error.status === 409 && error.code === 'ALREADY_CANCELLED') return new InvoiceCancelledError(id ?? 'unknown');
    if (error.status === 409 && error.code === 'IMMUTABLE_INVOICE') return new InvoiceImmutableError(id ?? 'unknown', 'finalized');
    return error;
  }
  return error;
}

export async function getInvoices(): Promise<Invoice[]> {
  const res = await authenticatedApiRequest<{ items: ApiInvoice[] }>({ path: '/api/invoices', method: 'GET' });
  return (res.items ?? []).map(mapInvoice);
}

export async function getInvoiceById(id: string): Promise<Invoice> {
  try {
    const res = await authenticatedApiRequest<ApiInvoice>({ path: `/api/invoices/${encodeURIComponent(id)}`, method: 'GET' });
    return mapInvoice(res);
  } catch (error) { throw mapError(error, id); }
}

export async function createInvoice(
  data: InvoiceFormData,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  registrationStatus: GSTRegistrationStatus,
  sourceQuotationId: string | null = null
): Promise<Invoice> {
  const payload = buildPayload(data, supplierSnapshot, clientSnapshot, sourceQuotationId, registrationStatus);
  // computed_items carry time-based ids, so they are left out of the retry signature.
  const res = await retrySafeCreate<ApiInvoice>(
    '/api/invoices', { ...payload, computed_items: undefined }, { invoice: payload }
  );
  return mapInvoice(res);
}

export async function updateInvoice(
  id: string,
  data: InvoiceFormData,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  registrationStatus: GSTRegistrationStatus,
  expectedVersion?: number
): Promise<Invoice> {
  const current = await getInvoiceById(id);
  if (current.status !== 'draft') throw new InvoiceImmutableError(id, current.status);
  const payload = buildPayload(data, supplierSnapshot, clientSnapshot, current.sourceQuotationId, registrationStatus);
  try {
    const res = await authenticatedApiRequest<ApiInvoice>({
      path: `/api/invoices/${encodeURIComponent(id)}`, method: 'PUT', idempotencyKey: Crypto.randomUUID(),
      body: { expected_version: expectedVersion ?? current.version, invoice: payload },
    });
    return mapInvoice(res);
  } catch (error) { throw mapError(error, id); }
}

export async function deleteInvoice(id: string, expectedVersion?: number): Promise<void> {
  const current = await getInvoiceById(id);
  if (current.status !== 'draft' && current.status !== 'cancelled') {
    throw new InvoiceImmutableError(id, current.status);
  }
  try {
    await authenticatedApiRequest<{ deleted: boolean; id: string }>({
      path: `/api/invoices/${encodeURIComponent(id)}?expected_version=${expectedVersion ?? current.version}`,
      method: 'DELETE', idempotencyKey: Crypto.randomUUID(),
    });
  } catch (error) { throw mapError(error, id); }
}

export async function finalizeInvoice(
  id: string,
  registrationStatus?: GSTRegistrationStatus,
  expectedVersion?: number
): Promise<Invoice> {
  const current = await getInvoiceById(id);
  if (current.status !== 'draft') throw new InvoiceImmutableError(id, current.status);
  try {
    const res = await authenticatedApiRequest<ApiInvoice>({
      path: `/api/invoices/${encodeURIComponent(id)}/finalize`,
      method: 'POST',
      idempotencyKey: Crypto.randomUUID(),
      body: {
        expected_version: expectedVersion ?? current.version,
        ...(registrationStatus ? { registration_status: registrationStatus } : {}),
      },
    });
    return mapInvoice(res);
  } catch (error) { throw mapError(error, id); }
}

export async function cancelInvoice(id: string, expectedVersion?: number): Promise<Invoice> {
  const current = await getInvoiceById(id);
  if (current.status === 'cancelled') throw new InvoiceCancelledError(id);
  if (current.status !== 'finalized') throw new InvoiceImmutableError(id, current.status);
  try {
    const res = await authenticatedApiRequest<ApiInvoice>({
      path: `/api/invoices/${encodeURIComponent(id)}/cancel`,
      method: 'POST',
      idempotencyKey: Crypto.randomUUID(),
      body: { expected_version: expectedVersion ?? current.version },
    });
    return mapInvoice(res);
  } catch (error) { throw mapError(error, id); }
}

/** Folds the quotation-level discount into a line discount (invoices have no document discount). */
function combinedDiscount(linePercent: number, documentPercent: number): number {
  const combined = 100 - ((100 - linePercent) * (100 - documentPercent)) / 100;
  return Math.round(combined * 1e6) / 1e6;
}

export async function convertQuotationToInvoice(
  quotation: Quotation,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  registrationStatus: GSTRegistrationStatus,
  placeOfSupply: string,
  documentTypeOverride?: Invoice['documentType']
): Promise<Invoice> {
  const notes = quotation.notes?.trim();
  // Only regular registrants can charge GST; validation rejects taxable lines otherwise.
  const supplyTreatment =
    registrationStatus === 'regular' ? 'taxable' : registrationStatus === 'composition' ? 'exempt' : 'non_gst';
  const formData: InvoiceFormData = {
    documentType: documentTypeOverride ?? permittedDocumentTypes(registrationStatus)[0],
    clientId: quotation.clientId ?? '',
    placeOfSupply,
    items: quotation.items.map((item) => {
      const discount = combinedDiscount(item.discountPercent, quotation.discountPercent);
      return {
        description: item.description,
        hsnSac: '',
        quantity: String(item.quantity),
        unitRate: String(item.unitRate),
        discountPercent: discount === 0 ? '' : String(discount),
        supplyTreatment,
        gstRatePercent: supplyTreatment === 'taxable' ? '18' : '0',
      };
    }),
    notes: notes ? `${notes}\n\nConverted from ${quotation.quotationNumber}.` : `Converted from ${quotation.quotationNumber}.`,
    terms: '',
  };
  return createInvoice(formData, supplierSnapshot, clientSnapshot, registrationStatus, quotation.id);
}
