import AsyncStorage from '@react-native-async-storage/async-storage';

import { validateClientForm } from './validation';
import type { Client, ClientFormData } from './types';

const STORAGE_KEY = '@quoteflow/clients';

export class ClientValidationError extends Error {
  constructor(
    public readonly fieldErrors: ReturnType<typeof validateClientForm>
  ) {
    super('Client information is invalid.');
    this.name = 'ClientValidationError';
  }
}

function validateAndNormalize(data: ClientFormData): ClientFormData {
  const normalized: ClientFormData = {
    name: data.name.trim(),
    phone: data.phone.trim(),
    businessName: data.businessName.trim(),
    email: data.email.trim(),
    gstin: data.gstin.trim().toUpperCase(),
    billingAddress: data.billingAddress.trim(),
  };

  const errors = validateClientForm(normalized);

  if (Object.keys(errors).length > 0) {
    throw new ClientValidationError(errors);
  }

  return normalized;
}

async function readClients(): Promise<Client[]> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY);

  if (!stored) return [];

  const clients: unknown = JSON.parse(stored);

  if (!Array.isArray(clients)) {
    throw new Error('Invalid client storage data.');
  }

  return clients as Client[];
}

async function writeClients(clients: Client[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(clients));
}

export async function getClients(): Promise<Client[]> {
  const clients = await readClients();

  return clients.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createClient(data: ClientFormData): Promise<Client> {
  const validData = validateAndNormalize(data);
  const clients = await readClients();
  const now = new Date().toISOString();

  const client: Client = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    ...validData,
    businessName: validData.businessName || null,
    email: validData.email || null,
    gstin: validData.gstin || null,
    billingAddress: validData.billingAddress || null,
    createdAt: now,
    updatedAt: now,
  };

  await writeClients([client, ...clients]);

  return client;
}

export async function updateClient(
  id: string,
  data: ClientFormData
): Promise<void> {
  const validData = validateAndNormalize(data);
  const clients = await readClients();
  const existing = clients.find((client) => client.id === id);

  if (!existing) {
    throw new Error('Client not found.');
  }

  const updatedClients = clients.map((client) =>
    client.id === id
      ? {
          ...client,
          ...validData,
          businessName: validData.businessName || null,
          email: validData.email || null,
          gstin: validData.gstin || null,
          billingAddress: validData.billingAddress || null,
          updatedAt: new Date().toISOString(),
        }
      : client
  );

  await writeClients(updatedClients);
}

export async function deleteClient(id: string): Promise<void> {
  const clients = await readClients();
  await writeClients(clients.filter((client) => client.id !== id));
}
