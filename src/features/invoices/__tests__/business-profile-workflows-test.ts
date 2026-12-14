import AsyncStorage from '@react-native-async-storage/async-storage';

import { saveBusinessProfile } from '../../business-profile/business-profile-storage';
import type { BusinessProfileFormData } from '../../business-profile/types';
import {
  InvoiceBusinessProfileRequiredError,
  convertQuotationWithBusinessProfile,
  createInvoiceWithBusinessProfile,
  finalizeInvoiceWithBusinessProfile,
  updateInvoiceWithBusinessProfile,
} from '../business-profile-workflows';
import {
  createInvoice,
  getInvoiceById,
  getSequenceMap,
  InvoiceValidationError,
} from '../invoice-storage';
import type { InvoiceFormData, SupplierSnapshot } from '../types';
import type { ClientSnapshot, Quotation } from '../../quotations/types';

const CLIENT: ClientSnapshot = {
  name: 'Test Client',
  businessName: 'Client Pvt Ltd',
  phone: '9876543210',
  email: 'client@test.com',
  billingAddress: null,
  gstin: null,
};

const SUPPLIER: SupplierSnapshot = {
  name: 'Amit Kumar',
  businessName: 'AK Design Studio',
  gstin: '27AABCU9603R1ZM',
  address: '123 Main Street, Mumbai',
  stateCode: '27',
};

function makeProfileData(
  registrationStatus: BusinessProfileFormData['registrationStatus'] = 'regular',
  overrides: Partial<BusinessProfileFormData> = {}
): BusinessProfileFormData {
  return {
    ownerName: 'Amit Kumar',
    businessName: 'AK Design Studio',
    registrationStatus,
    gstin: registrationStatus === 'unregistered' ? '' : '27AABCU9603R1ZM',
    address: '123 Main Street, Mumbai',
    stateCode: '27',
    ...overrides,
  };
}

function makeFormData(overrides: Partial<InvoiceFormData> = {}): InvoiceFormData {
  return {
    documentType: 'tax_invoice',
    clientId: 'client-1',
    placeOfSupply: '27',
    items: [
      {
        description: 'Consulting',
        hsnSac: '9983',
        quantity: '1',
        unitRate: '10000',
        discountPercent: '',
        supplyTreatment: 'taxable',
        gstRatePercent: '18',
      },
    ],
    notes: '',
    terms: '',
    ...overrides,
  };
}

function makeQuotation(): Quotation {
  return {
    id: 'quotation-1',
    quotationNumber: 'QTN-2025-0001',
    status: 'sent',
    clientId: 'client-1',
    clientSnapshot: CLIENT,
    items: [
      {
        id: 'item-1',
        description: 'Design services',
        quantity: 1,
        unitRate: 10000,
        discountPercent: 0,
        total: 10000,
      },
    ],
    notes: 'Quotation notes',
    subtotal: 10000,
    discountPercent: 0,
    discountAmount: 0,
    grandTotal: 10000,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('business-profile invoice workflows', () => {
  test('blocks creating, editing, finalizing, and converting when no profile exists', async () => {
    const draft = await createInvoice(makeFormData(), SUPPLIER, CLIENT, 'regular');

    await expect(
      createInvoiceWithBusinessProfile(makeFormData(), CLIENT)
    ).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);
    await expect(
      updateInvoiceWithBusinessProfile(draft.id, makeFormData(), CLIENT)
    ).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);
    await expect(
      finalizeInvoiceWithBusinessProfile(draft.id)
    ).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);
    await expect(
      convertQuotationWithBusinessProfile(makeQuotation(), CLIENT, '27')
    ).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);

    await expect(getInvoiceById(draft.id)).resolves.toMatchObject({
      status: 'draft',
      notes: null,
    });
  });

  test('uses the regular profile supplier snapshot and eligibility', async () => {
    await saveBusinessProfile(makeProfileData());

    const invoice = await createInvoiceWithBusinessProfile(makeFormData(), CLIENT);

    expect(invoice.documentType).toBe('tax_invoice');
    expect(invoice.supplierSnapshot).toEqual(SUPPLIER);
    expect(invoice.isInterState).toBe(false);
  });

  test('enforces composition document eligibility using the saved status', async () => {
    await saveBusinessProfile(makeProfileData('composition'));

    await expect(
      createInvoiceWithBusinessProfile(makeFormData(), CLIENT)
    ).rejects.toMatchObject({
      name: 'InvoiceValidationError',
      fieldErrors: { documentType: expect.any(String) },
    });
    await expect(
      createInvoiceWithBusinessProfile(
        makeFormData({ documentType: 'bill_of_supply' }),
        CLIENT
      )
    ).rejects.toMatchObject({
      name: 'InvoiceValidationError',
      fieldErrors: {
        items: [
          expect.objectContaining({
            supplyTreatment: expect.stringContaining(
              'Composition levy calculation is not supported'
            ),
          }),
        ],
      },
    });

    const invoice = await createInvoiceWithBusinessProfile(
      makeFormData({
        documentType: 'bill_of_supply',
        items: [
          {
            description: 'Exempt supply',
            hsnSac: '',
            quantity: '1',
            unitRate: '10000',
            discountPercent: '',
            supplyTreatment: 'exempt',
            gstRatePercent: '0',
          },
        ],
      }),
      CLIENT
    );
    expect(invoice.documentType).toBe('bill_of_supply');
  });

  test('enforces the unregistered non-GST document type', async () => {
    await saveBusinessProfile(makeProfileData('unregistered'));

    await expect(
      createInvoiceWithBusinessProfile(makeFormData(), CLIENT)
    ).rejects.toBeInstanceOf(InvoiceValidationError);
    await expect(
      createInvoiceWithBusinessProfile(
        makeFormData({ documentType: 'non_gst_invoice' }),
        CLIENT
      )
    ).rejects.toMatchObject({
      name: 'InvoiceValidationError',
      fieldErrors: { items: [expect.objectContaining({ supplyTreatment: expect.any(String) })] },
    });

    const invoice = await createInvoiceWithBusinessProfile(
      makeFormData({
        documentType: 'non_gst_invoice',
        items: [
          {
            description: 'Non-GST supply',
            hsnSac: '',
            quantity: '1',
            unitRate: '10000',
            discountPercent: '',
            supplyTreatment: 'non_gst',
            gstRatePercent: '0',
          },
        ],
      }),
      CLIENT
    );
    expect(invoice.documentType).toBe('non_gst_invoice');
    expect(invoice.supplierSnapshot.gstin).toBeNull();
  });

  test('profile changes do not rewrite a previously issued supplier snapshot', async () => {
    await saveBusinessProfile(makeProfileData());
    const invoice = await createInvoiceWithBusinessProfile(makeFormData(), CLIENT);
    await finalizeInvoiceWithBusinessProfile(invoice.id);

    await saveBusinessProfile(
      makeProfileData('regular', {
        ownerName: 'Priya Sharma',
        businessName: 'PS Consulting',
        address: '9 Park Road, Mumbai',
      })
    );

    await expect(getInvoiceById(invoice.id)).resolves.toMatchObject({
      status: 'finalized',
      supplierSnapshot: SUPPLIER,
    });
  });

  test('current registration status is checked before finalization', async () => {
    await saveBusinessProfile(makeProfileData());
    const invoice = await createInvoiceWithBusinessProfile(makeFormData(), CLIENT);
    await saveBusinessProfile(makeProfileData('unregistered'));

    await expect(
      finalizeInvoiceWithBusinessProfile(invoice.id)
    ).rejects.toBeInstanceOf(InvoiceValidationError);
    await expect(getInvoiceById(invoice.id)).resolves.toMatchObject({
      status: 'draft',
      invoiceNumber: null,
    });
    await expect(getSequenceMap()).resolves.toEqual({});
  });

  test('quotation conversion requires an explicitly valid place of supply', async () => {
    await saveBusinessProfile(makeProfileData());
    const quotation = makeQuotation();

    await expect(
      convertQuotationWithBusinessProfile(quotation, CLIENT, '')
    ).rejects.toBeInstanceOf(InvoiceValidationError);
    await expect(
      convertQuotationWithBusinessProfile(quotation, CLIENT, '99')
    ).rejects.toBeInstanceOf(InvoiceValidationError);

    const converted = await convertQuotationWithBusinessProfile(
      quotation,
      CLIENT,
      '29'
    );
    expect(converted.placeOfSupply).toBe('29');
    expect(converted.isInterState).toBe(true);
    expect(converted.supplierSnapshot).toEqual(SUPPLIER);
    expect(converted.sourceQuotationId).toBe(quotation.id);
    expect(quotation.items).toHaveLength(1);
    expect(quotation.status).toBe('sent');
  });

  test('composition conversion is rejected when quotation items lack composition treatment', async () => {
    const quotation = makeQuotation();
    await saveBusinessProfile(makeProfileData('composition'));

    await expect(
      convertQuotationWithBusinessProfile(quotation, CLIENT, '27')
    ).rejects.toMatchObject({
      name: 'InvoiceValidationError',
      fieldErrors: {
        items: [
          expect.objectContaining({
            supplyTreatment: expect.stringContaining(
              'Composition levy calculation is not supported'
            ),
          }),
        ],
      },
    });

    await saveBusinessProfile(makeProfileData('unregistered'));
    const unregisteredInvoice = await convertQuotationWithBusinessProfile(
      quotation,
      CLIENT,
      '27'
    );
    expect(unregisteredInvoice.documentType).toBe('non_gst_invoice');
    expect(unregisteredInvoice.items[0].supplyTreatment).toBe('non_gst');
    expect(unregisteredInvoice.taxSummary.totalCgst).toBe(0);
    expect(unregisteredInvoice.taxSummary.totalSgst).toBe(0);
    expect(unregisteredInvoice.taxSummary.totalIgst).toBe(0);
  });

  test('editing a draft refreshes its supplier snapshot from the current profile', async () => {
    await saveBusinessProfile(makeProfileData());
    const invoice = await createInvoiceWithBusinessProfile(makeFormData(), CLIENT);
    await saveBusinessProfile(
      makeProfileData('regular', {
        ownerName: 'Priya Sharma',
        businessName: 'PS Consulting',
        address: '9 Park Road, Mumbai',
      })
    );

    const updated = await updateInvoiceWithBusinessProfile(
      invoice.id,
      makeFormData({ notes: 'updated' }),
      CLIENT
    );
    expect(updated.supplierSnapshot).toMatchObject({
      name: 'Priya Sharma',
      businessName: 'PS Consulting',
      address: '9 Park Road, Mumbai',
    });
  });
});
