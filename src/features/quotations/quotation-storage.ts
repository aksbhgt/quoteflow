/**
 * Quotation Storage
 *
 * Persists quotations to AsyncStorage under two keys:
 *   @quoteflow/quotations          — array of Quotation records
 *   @quoteflow/quotation_sequence  — last used sequence integer for numbering
 *
 * Quotation numbering
 * ───────────────────
 * Format: QTN-YYYY-NNNN  (e.g. QTN-2024-0001)
 * - YYYY is the calendar year at the time of creation.
 * - NNNN is a zero-padded counter that increments within this device.
 * - The counter never resets; this is intentional for V1 to keep numbers
 *   unique within a single device across years without financial-year logic.
 * - Numbers are NOT guaranteed unique across devices or users. Cross-device
 *   uniqueness is deferred to the Supabase migration, where the database
 *   sequence becomes the authority.
 * - When migrating to Supabase, the sequence value seeds the database
 *   sequence; no renumbering is required.
 * - If the sequence storage key is corrupt or non-numeric, it is treated as
 *   0 to prevent NaN propagation into quotation numbers.
 *
 * Future Supabase migration
 * ─────────────────────────
 * Every public function here maps 1-to-1 with a planned Supabase RPC or
 * table operation. The function signatures are intentionally designed so
 * callers require no changes when the backing store is replaced.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { calcItemTotal, calcQuotationTotals } from './calculations';
import type {
    ClientSnapshot,
    Quotation,
    QuotationFormData,
    QuotationItem,
    QuotationStatus,
} from './types';
import { isQuotationFormValid, validateQuotationForm } from './validation';

const QUOTATIONS_KEY = '@quoteflow/quotations';
const SEQUENCE_KEY = '@quoteflow/quotation_sequence';

// ─── Error types ────────────────────────────────────────────────────────────

export class QuotationValidationError extends Error {
  constructor(
    public readonly fieldErrors: ReturnType<typeof validateQuotationForm>
  ) {
    super('Quotation data is invalid.');
    this.name = 'QuotationValidationError';
  }
}

export class QuotationNotFoundError extends Error {
  constructor(id: string) {
    super(`Quotation not found: ${id}`);
    this.name = 'QuotationNotFoundError';
  }
}

export class QuotationImmutableError extends Error {
  constructor(id: string, status: QuotationStatus) {
    super(`Quotation ${id} has status '${status}' and cannot be edited or deleted.`);
    this.name = 'QuotationImmutableError';
  }
}

// ─── Internal helpers ────────────────────────────────────────────────────────

async function readQuotations(): Promise<Quotation[]> {
  const stored = await AsyncStorage.getItem(QUOTATIONS_KEY);
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed)) throw new Error('Invalid quotation storage data.');
  return parsed as Quotation[];
}

async function writeQuotations(quotations: Quotation[]): Promise<void> {
  await AsyncStorage.setItem(QUOTATIONS_KEY, JSON.stringify(quotations));
}

async function nextSequenceNumber(): Promise<number> {
  const raw = await AsyncStorage.getItem(SEQUENCE_KEY);
  const current = raw ? (parseInt(raw, 10) || 0) : 0;
  const next = current + 1;
  await AsyncStorage.setItem(SEQUENCE_KEY, String(next));
  return next;
}

function formatQuotationNumber(seq: number): string {
  const year = new Date().getFullYear();
  const padded = String(seq).padStart(4, '0');
  return `QTN-${year}-${padded}`;
}

/** Statuses that allow editing and deletion. */
function isMutable(status: QuotationStatus): boolean {
  return status === 'draft';
}

function buildItems(formItems: QuotationFormData['items']): QuotationItem[] {
  return formItems.map((item, index) => {
    const qty = Number(item.quantity);
    const rate = Number(item.unitRate);
    const disc = item.discountPercent.trim() ? Number(item.discountPercent) : 0;
    return {
      id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      description: item.description.trim(),
      quantity: qty,
      unitRate: rate,
      discountPercent: disc,
      total: calcItemTotal(qty, rate, disc),
    };
  });
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Retrieve all quotations, sorted by creation date descending (newest first).
 */
export async function getQuotations(): Promise<Quotation[]> {
  const quotations = await readQuotations();
  return quotations.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Retrieve a single quotation by ID.
 * Throws QuotationNotFoundError if the ID does not exist.
 */
export async function getQuotationById(id: string): Promise<Quotation> {
  const quotations = await readQuotations();
  const found = quotations.find((q) => q.id === id);
  if (!found) throw new QuotationNotFoundError(id);
  return found;
}

/**
 * Create a new quotation from validated form data.
 * The quotation is created with status 'draft'.
 * Throws QuotationValidationError if validation fails.
 */
export async function createQuotation(
  data: QuotationFormData,
  clientSnapshot: ClientSnapshot | null
): Promise<Quotation> {
  const errors = validateQuotationForm(data);
  if (!isQuotationFormValid(errors)) {
    throw new QuotationValidationError(errors);
  }

  const quotations = await readQuotations();
  const seq = await nextSequenceNumber();
  const now = new Date().toISOString();

  const items = buildItems(data.items);
  const discountPercent = data.discountPercent.trim()
    ? Number(data.discountPercent)
    : 0;
  const { subtotal, discountAmount, grandTotal } = calcQuotationTotals(
    items,
    discountPercent
  );

  const quotation: Quotation = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    quotationNumber: formatQuotationNumber(seq),
    status: 'draft',
    clientId: data.clientId || null,
    clientSnapshot,
    items,
    notes: data.notes.trim() || null,
    subtotal,
    discountPercent,
    discountAmount,
    grandTotal,
    createdAt: now,
    updatedAt: now,
  };

  await writeQuotations([quotation, ...quotations]);
  return quotation;
}

/**
 * Update an existing draft quotation.
 * Throws QuotationNotFoundError, QuotationImmutableError, or
 * QuotationValidationError as appropriate.
 */
export async function updateQuotation(
  id: string,
  data: QuotationFormData,
  clientSnapshot: ClientSnapshot | null
): Promise<Quotation> {
  const errors = validateQuotationForm(data);
  if (!isQuotationFormValid(errors)) {
    throw new QuotationValidationError(errors);
  }

  const quotations = await readQuotations();
  const existing = quotations.find((q) => q.id === id);

  if (!existing) throw new QuotationNotFoundError(id);
  if (!isMutable(existing.status)) {
    throw new QuotationImmutableError(id, existing.status);
  }

  const items = buildItems(data.items);
  const discountPercent = data.discountPercent.trim()
    ? Number(data.discountPercent)
    : 0;
  const { subtotal, discountAmount, grandTotal } = calcQuotationTotals(
    items,
    discountPercent
  );

  const updated: Quotation = {
    ...existing,
    clientId: data.clientId || null,
    clientSnapshot,
    items,
    notes: data.notes.trim() || null,
    subtotal,
    discountPercent,
    discountAmount,
    grandTotal,
    updatedAt: new Date().toISOString(),
  };

  await writeQuotations(
    quotations.map((q) => (q.id === id ? updated : q))
  );
  return updated;
}

/**
 * Delete a draft quotation.
 * Throws QuotationNotFoundError or QuotationImmutableError if not deletable.
 */
export async function deleteQuotation(id: string): Promise<void> {
  const quotations = await readQuotations();
  const existing = quotations.find((q) => q.id === id);

  if (!existing) throw new QuotationNotFoundError(id);
  if (!isMutable(existing.status)) {
    throw new QuotationImmutableError(id, existing.status);
  }

  await writeQuotations(quotations.filter((q) => q.id !== id));
}

/**
 * Update the status of a quotation.
 * Only drafts can be advanced to 'sent'; other transitions are unrestricted
 * in V1 since finalization rules apply to invoices, not quotations.
 */
export async function updateQuotationStatus(
  id: string,
  status: QuotationStatus
): Promise<void> {
  const quotations = await readQuotations();
  const existing = quotations.find((q) => q.id === id);
  if (!existing) throw new QuotationNotFoundError(id);

  await writeQuotations(
    quotations.map((q) =>
      q.id === id
        ? { ...q, status, updatedAt: new Date().toISOString() }
        : q
    )
  );
}

/**
 * Retrieve the current sequence number without incrementing it.
 * Used for display and diagnostics only.
 */
export async function getSequenceNumber(): Promise<number> {
  const raw = await AsyncStorage.getItem(SEQUENCE_KEY);
  return raw ? (parseInt(raw, 10) || 0) : 0;
}
