import * as Crypto from 'expo-crypto';

import { authenticatedApiRequest, ApiRequestError } from '../auth/api-client';
import { validateClientForm } from './validation';
import type { Client, ClientFormData } from './types';

export class ClientValidationError extends Error {
  constructor(
    public readonly fieldErrors: ReturnType<typeof validateClientForm>
  ) {
    super('Client information is invalid.');
    this.name = 'ClientValidationError';
  }
}

function normalize(data: ClientFormData): ClientFormData {
  return {
    name: data.name.trim(),
    phone: data.phone.trim(),
    businessName: data.businessName.trim(),
    email: data.email.trim(),
    gstin: data.gstin.trim().toUpperCase(),
    billingAddress: data.billingAddress.trim(),
  };
}

function validateAndNormalize(data: ClientFormData): ClientFormData {
  const normalized = normalize(data);
  const errors = validateClientForm(normalized);
  if (Object.keys(errors).length > 0) {
    throw new ClientValidationError(errors);
  }
  return normalized;
}

type ApiClient = {
  id: string;
  name: string;
  phone: string;
  business_name: string | null;
  email: string | null;
  gstin: string | null;
  billing_address: string | null;
  version: number;
  created_at: string;
  updated_at: string;
};

function mapClient(doc: ApiClient): Client {
  return {
    id: doc.id,
    name: doc.name,
    phone: doc.phone,
    businessName: doc.business_name ?? null,
    email: doc.email ?? null,
    gstin: doc.gstin ?? null,
    billingAddress: doc.billing_address ?? null,
    version: doc.version,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  };
}

function payload(data: ClientFormData) {
  const valid = validateAndNormalize(data);
  return {
    name: valid.name,
    phone: valid.phone,
    business_name: valid.businessName || null,
    email: valid.email || null,
    gstin: valid.gstin || null,
    billing_address: valid.billingAddress || null,
  };
}

export async function getClients(): Promise<Client[]> {
  const res = await authenticatedApiRequest<{ items: ApiClient[] }>({
    path: '/api/clients',
    method: 'GET',
  });
  return (res.items ?? []).map(mapClient);
}

export async function createClient(data: ClientFormData): Promise<Client> {
  const res = await authenticatedApiRequest<ApiClient>({
    path: '/api/clients',
    method: 'POST',
    idempotencyKey: Crypto.randomUUID(),
    body: { client: payload(data) },
  });
  return mapClient(res);
}

export async function updateClient(
  id: string,
  data: ClientFormData,
  expectedVersion: number
): Promise<Client> {
  const res = await authenticatedApiRequest<ApiClient>({
    path: `/api/clients/${encodeURIComponent(id)}`,
    method: 'PUT',
    idempotencyKey: Crypto.randomUUID(),
    body: { expected_version: expectedVersion, client: payload(data) },
  });
  return mapClient(res);
}

export async function deleteClient(id: string, expectedVersion: number): Promise<void> {
  await authenticatedApiRequest<{ deleted: boolean; id: string }>({
    path: `/api/clients/${encodeURIComponent(id)}?expected_version=${expectedVersion}`,
    method: 'DELETE',
    idempotencyKey: Crypto.randomUUID(),
  });
}

export function isClientVersionConflict(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 409 && error.code === 'VERSION_CONFLICT';
}

export function getClientApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) return error.message || fallback;
  if (error instanceof Error) return error.message;
  return fallback;
}
