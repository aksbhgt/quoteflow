import { getBusinessProfile } from '../business-profile/business-profile-storage';
import type { BusinessProfile } from '../business-profile/types';
import type { ClientSnapshot, Quotation } from '../quotations/types';
import {
  convertQuotationToInvoice,
  createInvoice,
  finalizeInvoice,
  updateInvoice,
} from './invoice-storage';
import type { Invoice, InvoiceFormData, SupplierSnapshot } from './types';
import { permittedDocumentTypes } from './validation';

export class InvoiceBusinessProfileRequiredError extends Error {
  constructor() {
    super(
      'Complete Settings → Business Profile before creating or editing invoices, finalizing invoices, or converting quotations.'
    );
    this.name = 'InvoiceBusinessProfileRequiredError';
  }
}

export function supplierSnapshotFromBusinessProfile(
  profile: BusinessProfile
): SupplierSnapshot {
  return {
    name: profile.ownerName,
    businessName: profile.businessName,
    gstin: profile.gstin,
    address: profile.address,
    stateCode: profile.stateCode,
  };
}

async function requireBusinessProfile(): Promise<BusinessProfile> {
  const profile = await getBusinessProfile();
  if (!profile) throw new InvoiceBusinessProfileRequiredError();
  return profile;
}

export async function createInvoiceWithBusinessProfile(
  data: InvoiceFormData,
  clientSnapshot: ClientSnapshot | null
): Promise<Invoice> {
  const profile = await requireBusinessProfile();
  return createInvoice(
    data,
    supplierSnapshotFromBusinessProfile(profile),
    clientSnapshot,
    profile.registrationStatus
  );
}

export async function updateInvoiceWithBusinessProfile(
  id: string,
  data: InvoiceFormData,
  clientSnapshot: ClientSnapshot | null,
  expectedVersion?: number
): Promise<Invoice> {
  const profile = await requireBusinessProfile();
  return updateInvoice(
    id,
    data,
    supplierSnapshotFromBusinessProfile(profile),
    clientSnapshot,
    profile.registrationStatus,
    expectedVersion
  );
}

export async function convertQuotationWithBusinessProfile(
  quotation: Quotation,
  clientSnapshot: ClientSnapshot | null,
  placeOfSupply: string
): Promise<Invoice> {
  const profile = await requireBusinessProfile();
  const documentType = permittedDocumentTypes(profile.registrationStatus)[0];
  return convertQuotationToInvoice(
    quotation,
    supplierSnapshotFromBusinessProfile(profile),
    clientSnapshot,
    profile.registrationStatus,
    placeOfSupply,
    documentType
  );
}

export async function finalizeInvoiceWithBusinessProfile(
  id: string,
  expectedVersion?: number
): Promise<Invoice> {
  const profile = await requireBusinessProfile();
  return finalizeInvoice(id, profile.registrationStatus, expectedVersion);
}
