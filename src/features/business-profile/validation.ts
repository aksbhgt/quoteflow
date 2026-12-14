import type { GSTRegistrationStatus } from '../invoices/types';
import {
  stateCodeFromGSTIN,
  validateGSTIN,
  validateStateCode,
} from '../invoices/validation';
import type {
  BusinessProfileFormData,
  BusinessProfileFormErrors,
} from './types';

const REGISTRATION_STATUSES: GSTRegistrationStatus[] = [
  'regular',
  'composition',
  'unregistered',
];

export function normalizeBusinessProfileFormData(
  data: BusinessProfileFormData
): BusinessProfileFormData {
  return {
    ownerName: data.ownerName.trim(),
    businessName: data.businessName.trim(),
    registrationStatus: data.registrationStatus,
    gstin: data.gstin.trim().toUpperCase(),
    address: data.address.trim(),
    stateCode: data.stateCode.trim(),
  };
}

export function validateBusinessProfileForm(
  data: BusinessProfileFormData
): BusinessProfileFormErrors {
  const normalized = normalizeBusinessProfileFormData(data);
  const errors: BusinessProfileFormErrors = {};

  if (!normalized.ownerName) {
    errors.ownerName = 'Owner or contact name is required.';
  } else if (
    normalized.ownerName.length < 2 ||
    normalized.ownerName.length > 100
  ) {
    errors.ownerName = 'Name must contain 2–100 characters.';
  }

  if (!normalized.businessName) {
    errors.businessName = 'Business or trade name is required.';
  } else if (
    normalized.businessName.length < 2 ||
    normalized.businessName.length > 150
  ) {
    errors.businessName = 'Business name must contain 2–150 characters.';
  }

  const hasValidRegistrationStatus = REGISTRATION_STATUSES.includes(
    normalized.registrationStatus as GSTRegistrationStatus
  );
  if (!hasValidRegistrationStatus) {
    errors.registrationStatus = 'Select a GST registration status.';
  }

  if (!normalized.address) {
    errors.address = 'Business address is required.';
  } else if (normalized.address.length > 500) {
    errors.address = 'Business address cannot exceed 500 characters.';
  }

  const gstinError = validateGSTIN(normalized.gstin);
  if (gstinError) {
    errors.gstin = gstinError;
  } else if (
    (normalized.registrationStatus === 'regular' ||
      normalized.registrationStatus === 'composition') &&
    !normalized.gstin
  ) {
    errors.gstin = 'GSTIN is required for GST-registered businesses.';
  }

  const gstinStateCode = gstinError
    ? null
    : stateCodeFromGSTIN(normalized.gstin);
  if (normalized.stateCode) {
    const stateCodeError = validateStateCode(normalized.stateCode);
    if (stateCodeError) {
      errors.stateCode = 'Enter a recognized Indian state/UT code.';
    } else if (
      gstinStateCode &&
      normalized.stateCode !== gstinStateCode
    ) {
      errors.stateCode = 'State code must match the GSTIN.';
    }
  } else if (!gstinStateCode) {
    errors.stateCode = 'State code is required unless derived from a valid GSTIN.';
  }

  return errors;
}
