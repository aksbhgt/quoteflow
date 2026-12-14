/**
 * Invoice Storage
 *
 * Persists invoices to AsyncStorage under two keys:
 *   @quoteflow/invoices          — array of Invoice records
 *   @quoteflow/invoice_sequence  — JSON map of financial-year → last sequence integer
 *                                  e.g. {"2024-25": 3, "2025-26": 1}
 *
 * ═══════════════════════════════════════════════════════════════
 * INVOICE NUMBERING
 * ═══════════════════════════════════════════════════════════════
 * Format: INV-YYYY-YY-NNNN  (e.g. INV-2025-26-0001)
 *   YYYY-YY = financial year (April 1 → March 31)
 *   NNNN    = zero-padded counter, per financial year, never reset
 *
 * Numbers are allocated ONLY on successful finalization, never on draft
 * creation. Once allocated, a number is never reused — including cancelled
 * invoices. The counter only ever increments.
 *
 * ⚠ LOCAL STORAGE LIMITATION
 * ───────────────────────────
 * AsyncStorage is device-local. This numbering scheme does NOT guarantee
 * uniqueness across multiple devices or users. For statutory GST invoicing
 * in a multi-device environment, replace with a Supabase transactional RPC
 * (see types.ts header for the required implementation).
 *
 * ═══════════════════════════════════════════════════════════════
 * IMMUTABILITY RULES
 * ═══════════════════════════════════════════════════════════════
 * - draft     → fully editable, deletable
 * - finalized → immutable; only transition allowed is → cancelled
 * - cancelled → immutable; no further transitions
 *
 * ═══════════════════════════════════════════════════════════════
 * SEQUENCE CORRUPTION GUARD
 * ═══════════════════════════════════════════════════════════════
 * If the stored sequence JSON or any counter is invalid, finalization is
 * rejected and the corrupted key is left unchanged. Only a missing key
 * initializes a new sequence.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ClientSnapshot, Quotation } from '../quotations/types';
import { calcInvoiceItem, calcInvoiceTotals, determineIsInterState } from './gst-calculations';
import type {
    GSTRegistrationStatus,
    Invoice,
    InvoiceFormData,
    InvoiceItemFormData,
    InvoiceStatus,
    SupplierSnapshot,
} from './types';
import {
    isInvoiceFormValid,
    validateDocumentTypeEligibility,
    validateInvoiceContext,
    validateInvoiceForm,
} from './validation';

const INVOICES_KEY = '@quoteflow/invoices';
const INVOICE_SEQ_KEY = '@quoteflow/invoice_sequence';

// ─── Error types ──────────────────────────────────────────────────────────────

export class InvoiceValidationError extends Error {
  constructor(
    public readonly fieldErrors: ReturnType<typeof validateInvoiceForm>
  ) {
    super('Invoice data is invalid.');
    this.name = 'InvoiceValidationError';
  }
}

export class InvoiceNotFoundError extends Error {
  constructor(id: string) {
    super(`Invoice not found: ${id}`);
    this.name = 'InvoiceNotFoundError';
  }
}

export class InvoiceImmutableError extends Error {
  constructor(id: string, status: InvoiceStatus) {
    super(
      `Invoice ${id} has status '${status}' and cannot be edited or deleted.`
    );
    this.name = 'InvoiceImmutableError';
  }
}

export class InvoiceCancelledError extends Error {
  constructor(id: string) {
    super(`Invoice ${id} is already cancelled.`);
    this.name = 'InvoiceCancelledError';
  }
}

export class InvoiceSequenceCorruptionError extends Error {
  constructor() {
    super('Invoice sequence storage is corrupted.');
    this.name = 'InvoiceSequenceCorruptionError';
  }
}

export class InvoiceSequenceExhaustedError extends Error {
  constructor() {
    super('Invoice sequence has reached the maximum safe integer.');
    this.name = 'InvoiceSequenceExhaustedError';
  }
}

// ─── Financial year helpers ───────────────────────────────────────────────────

/**
 * Return the financial year string for a given Date.
 * Financial year runs April 1 – March 31.
 * e.g. Date in Jan 2026 → "2025-26"; Date in Apr 2026 → "2026-27"
 */
export function financialYearForDate(date: Date): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1; // 1-based
  const fy = month >= 4 ? year : year - 1;
  return `${fy}-${String(fy + 1).slice(2)}`;
}

/** Return the current financial year string. */
export function currentFinancialYear(): string {
  return financialYearForDate(new Date());
}

/** Format an invoice number from financial year and sequence integer. */
function formatInvoiceNumber(financialYear: string, seq: number): string {
  return `INV-${financialYear}-${String(seq).padStart(4, '0')}`;
}

// ─── Internal helpers ────────────────────────────────────────────────────────

async function readInvoices(): Promise<Invoice[]> {
  const stored = await AsyncStorage.getItem(INVOICES_KEY);
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed)) throw new Error('Invalid invoice storage data.');
  return parsed as Invoice[];
}

async function writeInvoices(invoices: Invoice[]): Promise<void> {
  await AsyncStorage.setItem(INVOICES_KEY, JSON.stringify(invoices));
}

/**
 * Read the sequence map, increment for the given financial year, write it
 * back, and return the new sequence number. These AsyncStorage operations
 * are separate and do not form an atomic transaction.
 *
 * The map is stored as a JSON object: Record<string, number>.
 * Corrupt sequence data is rejected without modifying the stored value.
 */
async function nextInvoiceSequence(financialYear: string): Promise<number> {
  const raw = await AsyncStorage.getItem(INVOICE_SEQ_KEY);
  let seqMap: Record<string, number>;

  if (raw === null) {
    seqMap = {};
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new InvoiceSequenceCorruptionError();
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new InvoiceSequenceCorruptionError();
    }

    seqMap = parsed as Record<string, number>;
    for (const value of Object.values(seqMap)) {
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 0
      ) {
        throw new InvoiceSequenceCorruptionError();
      }
    }
  }

  const current = seqMap[financialYear] ?? 0;
  if (current === Number.MAX_SAFE_INTEGER) {
    throw new InvoiceSequenceExhaustedError();
  }
  const next = current + 1;
  seqMap[financialYear] = next;

  await AsyncStorage.setItem(INVOICE_SEQ_KEY, JSON.stringify(seqMap));
  return next;
}

/** Only drafts may be edited or deleted. */
function isDraftMutable(status: InvoiceStatus): boolean {
  return status === 'draft';
}

/** Build computed InvoiceItem array from raw form items. */
function buildInvoiceItems(
  formItems: InvoiceItemFormData[],
  isInterState: boolean
): Invoice['items'] {
  return formItems.map((item, index) => {
    const id = `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`;
    return calcInvoiceItem(item, isInterState, id);
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Retrieve all invoices, sorted by creation date descending (newest first).
 */
export async function getInvoices(): Promise<Invoice[]> {
  const invoices = await readInvoices();
  return invoices.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Retrieve a single invoice by ID.
 * Throws InvoiceNotFoundError if the ID does not exist.
 */
export async function getInvoiceById(id: string): Promise<Invoice> {
  const invoices = await readInvoices();
  const found = invoices.find((inv) => inv.id === id);
  if (!found) throw new InvoiceNotFoundError(id);
  return found;
}

/**
 * Create a new draft invoice from validated form data.
 *
 * @param data              - Raw form data (validated here).
 * @param supplierSnapshot  - Snapshot of the business owner's details.
 * @param clientSnapshot    - Snapshot of the selected client, or null.
 * @param registrationStatus - GST registration status of the supplier.
 * @param sourceQuotationId - Set when converting from a quotation.
 *
 * Throws InvoiceValidationError if the form data is invalid.
 */
export async function createInvoice(
  data: InvoiceFormData,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  registrationStatus: GSTRegistrationStatus,
  sourceQuotationId: string | null = null
): Promise<Invoice> {
  const errors = validateInvoiceForm(
    data,
    registrationStatus,
    supplierSnapshot
  );
  if (!isInvoiceFormValid(errors)) {
    throw new InvoiceValidationError(errors);
  }

  const invoices = await readInvoices();
  const now = new Date().toISOString();

  const isInterState = determineIsInterState(
    supplierSnapshot.stateCode,
    data.placeOfSupply
  );

  const items = buildInvoiceItems(data.items, isInterState);
  const taxSummary = calcInvoiceTotals(items);

  const invoice: Invoice = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    invoiceNumber: null,
    financialYear: null,
    status: 'draft',
    documentType: data.documentType,
    supplierSnapshot,
    clientId: data.clientId || null,
    clientSnapshot,
    placeOfSupply: data.placeOfSupply,
    isInterState,
    items,
    taxSummary,
    notes: data.notes.trim() || null,
    terms: data.terms.trim() || null,
    sourceQuotationId,
    createdAt: now,
    updatedAt: now,
    finalizedAt: null,
    cancelledAt: null,
  };

  await writeInvoices([invoice, ...invoices]);
  return invoice;
}

/**
 * Update an existing draft invoice.
 *
 * Throws:
 *   InvoiceNotFoundError   — if the ID doesn't exist
 *   InvoiceImmutableError  — if status is not 'draft'
 *   InvoiceValidationError — if form data is invalid
 */
export async function updateInvoice(
  id: string,
  data: InvoiceFormData,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  registrationStatus: GSTRegistrationStatus
): Promise<Invoice> {
  const errors = validateInvoiceForm(
    data,
    registrationStatus,
    supplierSnapshot
  );
  if (!isInvoiceFormValid(errors)) {
    throw new InvoiceValidationError(errors);
  }

  const invoices = await readInvoices();
  const existing = invoices.find((inv) => inv.id === id);

  if (!existing) throw new InvoiceNotFoundError(id);
  if (!isDraftMutable(existing.status)) {
    throw new InvoiceImmutableError(id, existing.status);
  }

  const isInterState = determineIsInterState(
    supplierSnapshot.stateCode,
    data.placeOfSupply
  );

  const items = buildInvoiceItems(data.items, isInterState);
  const taxSummary = calcInvoiceTotals(items);

  const updated: Invoice = {
    ...existing,
    documentType: data.documentType,
    supplierSnapshot,
    clientId: data.clientId || null,
    clientSnapshot,
    placeOfSupply: data.placeOfSupply,
    isInterState,
    items,
    taxSummary,
    notes: data.notes.trim() || null,
    terms: data.terms.trim() || null,
    updatedAt: new Date().toISOString(),
  };

  await writeInvoices(invoices.map((inv) => (inv.id === id ? updated : inv)));
  return updated;
}

/**
 * Delete a draft invoice.
 *
 * Throws:
 *   InvoiceNotFoundError  — if the ID doesn't exist
 *   InvoiceImmutableError — if status is not 'draft'
 */
export async function deleteInvoice(id: string): Promise<void> {
  const invoices = await readInvoices();
  const existing = invoices.find((inv) => inv.id === id);

  if (!existing) throw new InvoiceNotFoundError(id);
  if (!isDraftMutable(existing.status)) {
    throw new InvoiceImmutableError(id, existing.status);
  }

  await writeInvoices(invoices.filter((inv) => inv.id !== id));
}

/**
 * Finalize an invoice: allocate a statutory invoice number and make it immutable.
 *
 * The sequence number is stored after all pre-checks and before the invoice
 * write. These AsyncStorage operations are not atomic: if invoice persistence
 * fails after allocation, the draft remains and the allocated number is
 * permanently retired to prevent reuse.
 *
 * Throws:
 *   InvoiceNotFoundError  — if the ID doesn't exist
 *   InvoiceImmutableError — if status is not 'draft'
 */
let finalizationQueue: Promise<void> = Promise.resolve();

async function finalizeInvoiceInQueue(
  id: string,
  registrationStatus: GSTRegistrationStatus
): Promise<Invoice> {
  const invoices = await readInvoices();
  const existing = invoices.find((inv) => inv.id === id);

  if (!existing) throw new InvoiceNotFoundError(id);
  if (!isDraftMutable(existing.status)) {
    throw new InvoiceImmutableError(id, existing.status);
  }

  const validationErrors: ReturnType<typeof validateInvoiceForm> = {
    ...validateInvoiceContext(
      existing.supplierSnapshot,
      existing.placeOfSupply,
      registrationStatus
    ),
  };
  const documentTypeError = validateDocumentTypeEligibility(
    existing.documentType,
    registrationStatus
  );
  if (documentTypeError) validationErrors.documentType = documentTypeError;
  if (
    registrationStatus === 'composition' &&
    existing.items.some((item) => item.supplyTreatment === 'taxable')
  ) {
    validationErrors.itemList =
      'Composition levy calculation is not supported for taxable items.';
  }
  if (Object.keys(validationErrors).length > 0) {
    throw new InvoiceValidationError(validationErrors);
  }

  // Allocate the number. From this point, the sequence has incremented.
  const fy = currentFinancialYear();
  const seq = await nextInvoiceSequence(fy);
  const invoiceNumber = formatInvoiceNumber(fy, seq);
  const now = new Date().toISOString();

  const finalized: Invoice = {
    ...existing,
    status: 'finalized',
    invoiceNumber,
    financialYear: fy,
    updatedAt: now,
    finalizedAt: now,
  };

  await writeInvoices(invoices.map((inv) => (inv.id === id ? finalized : inv)));
  return finalized;
}

export function finalizeInvoice(
  id: string,
  registrationStatus: GSTRegistrationStatus
): Promise<Invoice> {
  const operation = finalizationQueue.then(() =>
    finalizeInvoiceInQueue(id, registrationStatus)
  );
  finalizationQueue = operation.then(
    () => undefined,
    () => undefined
  );
  return operation;
}

/**
 * Cancel a finalized invoice.
 *
 * The invoice number is retained permanently — it is never reused.
 * Cancelled invoices are immutable; they cannot be re-opened or re-finalized.
 *
 * Throws:
 *   InvoiceNotFoundError   — if the ID doesn't exist
 *   InvoiceCancelledError  — if already cancelled
 *   InvoiceImmutableError  — if status is 'draft' (drafts are deleted, not cancelled)
 */
export async function cancelInvoice(id: string): Promise<Invoice> {
  const invoices = await readInvoices();
  const existing = invoices.find((inv) => inv.id === id);

  if (!existing) throw new InvoiceNotFoundError(id);
  if (existing.status === 'cancelled') throw new InvoiceCancelledError(id);
  if (existing.status === 'draft') {
    throw new InvoiceImmutableError(
      id,
      'draft' // drafts should be deleted, not cancelled
    );
  }

  const now = new Date().toISOString();
  const cancelled: Invoice = {
    ...existing,
    status: 'cancelled',
    updatedAt: now,
    cancelledAt: now,
  };

  await writeInvoices(invoices.map((inv) => (inv.id === id ? cancelled : inv)));
  return cancelled;
}

/**
 * Convert a quotation into a new draft invoice.
 *
 * The original quotation is NOT modified. The invoice's sourceQuotationId
 * is set to the quotation's ID. Items are populated from the quotation with
 * GST fields defaulted (supplyTreatment: 'taxable', gstRatePercent: '18')
 * — the user MUST review and edit these before finalizing.
 *
 * @param quotation         - The source quotation (read-only; not modified).
 * @param supplierSnapshot  - Snapshot of the business owner's details.
 * @param clientSnapshot    - Snapshot of the client (from the quotation or overridden).
 * @param registrationStatus - GST registration status of the supplier.
 * @param placeOfSupply     - Two-digit state code for place of supply.
 * @param documentType      - Document type for the new invoice.
 *
 * Returns the new draft invoice. The user must review GST fields before
 * finalizing.
 */
export async function convertQuotationToInvoice(
  quotation: Quotation,
  supplierSnapshot: SupplierSnapshot,
  clientSnapshot: ClientSnapshot | null,
  registrationStatus: GSTRegistrationStatus,
  placeOfSupply: string,
  documentType: Invoice['documentType']
): Promise<Invoice> {
  // Build form data from quotation items with default GST values.
  // Unregistered profiles use non-GST line treatment; the user must review
  // the treatment and rate before finalizing.
  const supplyTreatment =
    registrationStatus === 'unregistered' ? 'non_gst' : 'taxable';
  const formData: InvoiceFormData = {
    documentType,
    clientId: quotation.clientId ?? '',
    placeOfSupply,
    items: quotation.items.map((item) => ({
      description: item.description,
      hsnSac: '',
      quantity: String(item.quantity),
      unitRate: String(item.unitRate),
      discountPercent: item.discountPercent > 0 ? String(item.discountPercent) : '',
      supplyTreatment,
      gstRatePercent: supplyTreatment === 'taxable' ? '18' : '0',
    })),
    notes: quotation.notes ?? '',
    terms: '',
  };

  return createInvoice(
    formData,
    supplierSnapshot,
    clientSnapshot,
    registrationStatus,
    quotation.id
  );
}

/**
 * Retrieve the current sequence map without modifying it.
 * Used for display and diagnostics only.
 */
export async function getSequenceMap(): Promise<Record<string, number>> {
  const raw = await AsyncStorage.getItem(INVOICE_SEQ_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, number>;
    }
  } catch {
    // ignore
  }
  return {};
}
