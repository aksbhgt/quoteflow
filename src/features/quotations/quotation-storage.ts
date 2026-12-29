import * as Crypto from 'expo-crypto';

import { authenticatedApiRequest, ApiRequestError } from '../auth/api-client';
import { retrySafeCreate } from '../auth/retry-safe-create';
import type {
  ClientSnapshot,
  Quotation,
  QuotationFormData,
  QuotationStatus,
} from './types';
import { isQuotationFormValid, validateQuotationForm } from './validation';

export class QuotationValidationError extends Error {
  constructor(public readonly fieldErrors: ReturnType<typeof validateQuotationForm>) {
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

/** The draft was saved but the follow-up finalize call failed. */
export class QuotationFinalizeError extends Error {
  constructor(
    public readonly saved: Quotation & { version: number },
    cause: unknown
  ) {
    super(cause instanceof Error ? cause.message : 'Please try again.');
    this.name = 'QuotationFinalizeError';
  }
}

async function finalizeSaved(saved: Quotation & { version: number }) {
  try {
    return await finalizeQuotation(saved.id, saved.version);
  } catch (error) {
    throw new QuotationFinalizeError(saved, error);
  }
}

type ApiQuotation = {
  id: string;
  quotation_number: string;
  status: QuotationStatus;
  client_id: string | null;
  client_snapshot: {
    name: string;
    business_name: string | null;
    phone: string;
    email: string | null;
    billing_address: string | null;
    gstin: string | null;
  } | null;
  items: {
    id: string;
    description: string;
    quantity: number;
    unit_rate: number;
    discount_percent: number;
    total: number;
  }[];
  notes: string | null;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  grand_total: number;
  version: number;
  created_at: string;
  updated_at: string;
};

function mapSnapshot(snapshot: ClientSnapshot | null) {
  if (!snapshot) return null;
  return {
    name: snapshot.name,
    business_name: snapshot.businessName ?? null,
    phone: snapshot.phone,
    email: snapshot.email ?? null,
    billing_address: snapshot.billingAddress ?? null,
    gstin: snapshot.gstin ?? null,
  };
}

function mapQuotation(doc: ApiQuotation): Quotation & { version: number } {
  return {
    id: doc.id,
    quotationNumber: doc.quotation_number,
    status: doc.status,
    clientId: doc.client_id,
    clientSnapshot: doc.client_snapshot
      ? {
          name: doc.client_snapshot.name,
          businessName: doc.client_snapshot.business_name ?? null,
          phone: doc.client_snapshot.phone,
          email: doc.client_snapshot.email ?? null,
          billingAddress: doc.client_snapshot.billing_address ?? null,
          gstin: doc.client_snapshot.gstin ?? null,
        }
      : null,
    items: doc.items.map((i) => ({
      id: i.id,
      description: i.description,
      quantity: i.quantity,
      unitRate: i.unit_rate,
      discountPercent: i.discount_percent,
      total: i.total,
    })),
    notes: doc.notes ?? null,
    subtotal: doc.subtotal,
    discountPercent: doc.discount_percent,
    discountAmount: doc.discount_amount,
    grandTotal: doc.grand_total,
    version: doc.version,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  } as Quotation & { version: number };
}

function buildPayload(data: QuotationFormData, clientSnapshot: ClientSnapshot | null) {
  const errors = validateQuotationForm(data);
  if (!isQuotationFormValid(errors)) throw new QuotationValidationError(errors);
  return {
    client_id: data.clientId || null,
    client_snapshot: mapSnapshot(clientSnapshot),
    notes: data.notes.trim() || null,
    discount_percent: data.discountPercent.trim() ? Number(data.discountPercent) : 0,
    items: data.items.map((item) => ({
      description: item.description.trim(),
      quantity: Number(item.quantity),
      unit_rate: Number(item.unitRate),
      discount_percent: item.discountPercent.trim() ? Number(item.discountPercent) : 0,
    })),
  };
}

function toApiError(error: unknown, id?: string): unknown {
  if (error instanceof ApiRequestError) {
    if (error.status === 404) return new QuotationNotFoundError(id ?? 'unknown');
    if (error.status === 409 && error.code === 'IMMUTABLE_QUOTATION') {
      return new QuotationImmutableError(id ?? 'unknown', 'sent');
    }
    return error;
  }
  return error;
}

export async function getQuotations(): Promise<(Quotation & { version: number })[]> {
  const res = await authenticatedApiRequest<{ items: ApiQuotation[] }>({ path: '/api/quotations', method: 'GET' });
  return (res.items ?? []).map(mapQuotation);
}

export async function getQuotationById(id: string): Promise<Quotation & { version: number }> {
  try {
    const res = await authenticatedApiRequest<ApiQuotation>({ path: `/api/quotations/${encodeURIComponent(id)}`, method: 'GET' });
    return mapQuotation(res);
  } catch (error) {
    throw toApiError(error, id);
  }
}

export async function createQuotation(
  data: QuotationFormData,
  clientSnapshot: ClientSnapshot | null,
  options: { finalize?: boolean } = {}
): Promise<Quotation & { version: number }> {
  // "Finalize" issues the quotation using the existing supported status model.
  const payload = buildPayload(data, clientSnapshot);
  const res = await retrySafeCreate<ApiQuotation>('/api/quotations', payload, { quotation: payload });
  const created = mapQuotation(res);
  if (options.finalize) {
    return finalizeSaved(created);
  }
  return created;
}

export async function updateQuotation(
  id: string,
  data: QuotationFormData,
  clientSnapshot: ClientSnapshot | null,
  expectedVersion?: number,
  options: { finalize?: boolean } = {}
): Promise<Quotation & { version: number }> {
  const payload = buildPayload(data, clientSnapshot);
  let version = expectedVersion;
  if (version === undefined) {
    const current = await getQuotationById(id);
    version = (current as Quotation & { version: number }).version;
  }
  let updated: Quotation & { version: number };
  try {
    const res = await authenticatedApiRequest<ApiQuotation>({
      path: `/api/quotations/${encodeURIComponent(id)}`,
      method: 'PUT',
      idempotencyKey: Crypto.randomUUID(),
      body: {
        expected_version: version,
        quotation: payload,
      },
    });
    updated = mapQuotation(res);
  } catch (error) {
    throw toApiError(error, id);
  }
  // Outside the try: a finalize failure must still report that the edit was saved.
  return options.finalize ? finalizeSaved(updated) : updated;
}

export async function deleteQuotation(id: string, expectedVersion?: number): Promise<void> {
  let version = expectedVersion;
  if (version === undefined) {
    const current = await getQuotationById(id);
    version = (current as Quotation & { version: number }).version;
  }
  try {
    await authenticatedApiRequest<{ deleted: boolean; id: string }>({
      path: `/api/quotations/${encodeURIComponent(id)}?expected_version=${version}`,
      method: 'DELETE',
      idempotencyKey: Crypto.randomUUID(),
    });
  } catch (error) {
    throw toApiError(error, id);
  }
}

export async function updateQuotationStatus(
  id: string,
  status: QuotationStatus,
  expectedVersion?: number
): Promise<Quotation & { version: number }> {
  let version = expectedVersion;
  if (version === undefined) {
    const current = await getQuotationById(id);
    version = (current as Quotation & { version: number }).version;
  }
  try {
    const res = await authenticatedApiRequest<ApiQuotation>({
      path: `/api/quotations/${encodeURIComponent(id)}/status`,
      method: 'PATCH',
      idempotencyKey: Crypto.randomUUID(),
      body: { expected_version: version, status },
    });
    return mapQuotation(res);
  } catch (error) {
    throw toApiError(error, id);
  }
}

export async function finalizeQuotation(
  id: string,
  expectedVersion?: number
): Promise<Quotation & { version: number }> {
  // Existing backend status model has no "finalized"; issuing a quotation uses "sent".
  return updateQuotationStatus(id, 'sent', expectedVersion);
}

export async function getSequenceNumber(): Promise<number> {
  // Numbering is server-owned in the remote workflow.
  return 0;
}
