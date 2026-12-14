import type { GSTRegistrationStatus } from '../invoices/types';

export type BusinessProfile = {
  ownerName: string;
  businessName: string;
  registrationStatus: GSTRegistrationStatus;
  gstin: string | null;
  address: string;
  stateCode: string;
};

export type BusinessProfileFormData = {
  ownerName: string;
  businessName: string;
  registrationStatus: GSTRegistrationStatus | '';
  gstin: string;
  address: string;
  stateCode: string;
};

export type BusinessProfileFormErrors = Partial<
  Record<keyof BusinessProfileFormData, string>
>;
