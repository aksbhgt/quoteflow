import AsyncStorage from '@react-native-async-storage/async-storage';

const LEGACY_RECORDS = [
  {
    key: '@quoteflow/business_profile',
    label: 'Business profile',
    kind: 'profile',
  },
  { key: '@quoteflow/clients', label: 'Clients', kind: 'clients' },
  { key: '@quoteflow/quotations', label: 'Quotations', kind: 'quotations' },
  {
    key: '@quoteflow/quotation_sequence',
    label: 'Quotation number sequence',
    kind: 'quotation-sequence',
  },
  { key: '@quoteflow/invoices', label: 'Invoices', kind: 'invoices' },
  {
    key: '@quoteflow/invoice_sequence',
    label: 'Invoice number sequence',
    kind: 'invoice-sequence',
  },
] as const;

export type LegacyRecordStatus =
  | 'missing'
  | 'valid'
  | 'partial'
  | 'malformed'
  | 'unknown_version';

type LegacyRecordKind = (typeof LEGACY_RECORDS)[number]['kind'];

export type LegacyRecordInspection = {
  key: string;
  label: string;
  status: LegacyRecordStatus;
  recordCount: number | null;
  rawValue: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExpectedFields(
  value: unknown,
  fields: readonly string[]
): value is Record<string, unknown> {
  return isRecord(value) && fields.every((field) => field in value);
}

function hasStringFields(value: unknown, fields: readonly string[]): boolean {
  return (
    isRecord(value) &&
    fields.every((field) => typeof value[field] === 'string')
  );
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function hasUnknownVersion(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (Array.isArray(current)) {
      pending.push(...current);
    } else if (isRecord(current)) {
      if ('version' in current || 'schemaVersion' in current) return true;
      pending.push(...Object.values(current));
    }
  }
  return false;
}

function inspectJsonValue(
  kind: LegacyRecordKind,
  rawValue: string
): Pick<LegacyRecordInspection, 'status' | 'recordCount'> {
  if (kind === 'quotation-sequence') {
    if (!/^\d+$/.test(rawValue)) {
      return { status: 'malformed', recordCount: null };
    }
    const sequence = Number(rawValue);
    return Number.isSafeInteger(sequence)
      ? { status: 'valid', recordCount: 1 }
      : { status: 'partial', recordCount: 1 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    return { status: 'malformed', recordCount: null };
  }

  if (hasUnknownVersion(parsed)) {
    return { status: 'unknown_version', recordCount: null };
  }

  if (kind === 'profile') {
    const valid =
      hasExpectedFields(parsed, [
        'ownerName',
        'businessName',
        'registrationStatus',
        'gstin',
        'address',
        'stateCode',
      ]) &&
      typeof parsed.ownerName === 'string' &&
      typeof parsed.businessName === 'string' &&
      ['regular', 'composition', 'unregistered'].includes(
        String(parsed.registrationStatus)
      ) &&
      isNullableString(parsed.gstin) &&
      typeof parsed.address === 'string' &&
      typeof parsed.stateCode === 'string';
    return { status: valid ? 'valid' : 'partial', recordCount: 1 };
  }

  if (kind === 'invoice-sequence') {
    if (!isRecord(parsed)) {
      return { status: 'partial', recordCount: null };
    }
    const values = Object.values(parsed);
    const valid = values.every(
      (entry) =>
        typeof entry === 'number' &&
        Number.isSafeInteger(entry) &&
        entry >= 0
    );
    return {
      status: valid ? 'valid' : 'partial',
      recordCount: values.length,
    };
  }

  if (!Array.isArray(parsed)) {
    return { status: 'partial', recordCount: null };
  }

  const valid = parsed.every((entry) => {
    if (kind === 'clients') {
      return (
        hasStringFields(entry, [
          'id',
          'name',
          'phone',
          'createdAt',
          'updatedAt',
        ]) &&
        isRecord(entry) &&
        ['businessName', 'email', 'gstin', 'billingAddress'].every(
          (field) =>
            !(field in entry) || isNullableString(entry[field])
        )
      );
    }

    if (kind === 'quotations') {
      return (
        hasStringFields(entry, [
          'id',
          'quotationNumber',
          'status',
          'createdAt',
          'updatedAt',
        ]) &&
        isRecord(entry) &&
        Array.isArray(entry.items) &&
        typeof entry.subtotal === 'number' &&
        typeof entry.grandTotal === 'number'
      );
    }

    return (
      hasStringFields(entry, [
        'id',
        'status',
        'createdAt',
        'updatedAt',
      ]) &&
      isRecord(entry) &&
      Array.isArray(entry.items) &&
      isRecord(entry.supplierSnapshot)
    );
  });
  return {
    status: valid ? 'valid' : 'partial',
    recordCount: parsed.length,
  };
}

export async function inspectLegacyLocalData(): Promise<
  LegacyRecordInspection[]
> {
  return Promise.all(
    LEGACY_RECORDS.map(async ({ key, label, kind }) => {
      const rawValue = await AsyncStorage.getItem(key);
      if (rawValue === null) {
        return {
          key,
          label,
          status: 'missing' as const,
          recordCount: null,
          rawValue: null,
        };
      }

      return {
        key,
        label,
        ...inspectJsonValue(kind, rawValue),
        rawValue,
      };
    })
  );
}

export async function createLegacyDataExport(): Promise<string> {
  const records = (await inspectLegacyLocalData()).filter(
    (record) => record.rawValue !== null
  );

  return JSON.stringify(
    {
      format: 'quoteflow-legacy-local-data',
      exportVersion: 1,
      exportedAt: new Date().toISOString(),
      ownership: 'unverified',
      importAvailable: false,
      warning:
        'These records have no verified account ownership. They are exported as original raw values and must not be imported based only on user confirmation.',
      records,
    },
    null,
    2
  );
}
