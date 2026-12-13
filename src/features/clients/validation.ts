import type { ClientFormData } from './types';

export type ClientFormErrors = Partial<
  Record<keyof ClientFormData, string>
>;

const EMAIL_LOCAL_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;

const DOMAIN_LABEL_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function isValidEmail(value: string): boolean {
  if (value.length > 254) return false;

  const parts = value.split('@');

  if (parts.length !== 2) return false;

  const [local, domain] = parts;

  if (!local || local.length > 64 || !domain) return false;
  if (!EMAIL_LOCAL_PATTERN.test(local)) return false;
  if (domain.length > 253 || domain.includes('..')) return false;

  const labels = domain.split('.');

  if (labels.length < 2) return false;
  if (!/^[A-Za-z]{2,63}$/.test(labels[labels.length - 1])) return false;

  return labels.every(
    (label) => label.length <= 63 && DOMAIN_LABEL_PATTERN.test(label)
  );
}

function isValidIndianMobile(value: string): boolean {
  const compact = value.replace(/[ -]/g, '');
  return /^(?:\+91)?[6-9]\d{9}$/.test(compact);
}

export function validateClientForm(
  data: ClientFormData
): ClientFormErrors {
  const errors: ClientFormErrors = {};

  const name = data.name.trim();

  if (!name) {
    errors.name = 'Client name is required.';
  } else if (name.length < 2 || name.length > 100) {
    errors.name = 'Name must contain 2–100 characters.';
  }

  const phone = data.phone.trim();

  if (!phone) {
    errors.phone = 'Phone number is required.';
  } else if (!isValidIndianMobile(phone)) {
    errors.phone = 'Enter a valid 10-digit Indian mobile number, optionally with +91.';
  }

  const email = data.email.trim();

  if (email && !isValidEmail(email)) {
    errors.email = 'Enter a valid email address, such as name@example.com.';
  }

  const businessName = data.businessName.trim();

  if (businessName.length > 150) {
    errors.businessName = 'Business name cannot exceed 150 characters.';
  }

  const gstin = data.gstin.trim().toUpperCase();

  if (
    gstin &&
    !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)
  ) {
    errors.gstin = 'Enter a valid 15-character GSTIN.';
  }

  if (data.billingAddress.trim().length > 500) {
    errors.billingAddress = 'Billing address cannot exceed 500 characters.';
  }

  return errors;
}
