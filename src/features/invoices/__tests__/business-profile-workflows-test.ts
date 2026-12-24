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
import type { InvoiceFormData } from '../types';
import type { ClientSnapshot, Quotation } from '../../quotations/types';

const mockGetFirebaseAuth = jest.fn();
jest.mock('../../auth/firebase-client', () => ({
  getFirebaseAuth: () => mockGetFirebaseAuth(),
}));

const mockCreateInvoice = jest.fn();
const mockUpdateInvoice = jest.fn();
const mockFinalizeInvoice = jest.fn();
const mockGetInvoiceById = jest.fn();
const mockConvertQuotationToInvoice = jest.fn();
jest.mock('../invoice-storage', () => {
  const actual = jest.requireActual('../invoice-storage');
  return {
    ...actual,
    createInvoice: (...args: unknown[]) => mockCreateInvoice(...args),
    updateInvoice: (...args: unknown[]) => mockUpdateInvoice(...args),
    finalizeInvoice: (...args: unknown[]) => mockFinalizeInvoice(...args),
    getInvoiceById: (...args: unknown[]) => mockGetInvoiceById(...args),
    convertQuotationToInvoice: (...args: unknown[]) => mockConvertQuotationToInvoice(...args),
  };
});

const CLIENT: ClientSnapshot = {
  name: 'Test Client',
  businessName: 'Client Pvt Ltd',
  phone: '9876543210',
  email: 'client@test.com',
  billingAddress: null,
  gstin: null,
};

function makeProfileData(registrationStatus: BusinessProfileFormData['registrationStatus'] = 'regular'): BusinessProfileFormData {
  return {
    ownerName: 'Amit Kumar',
    businessName: 'AK Design Studio',
    registrationStatus,
    gstin: registrationStatus === 'unregistered' ? '' : '27AABCU9603R1ZM',
    address: '123 Main Street, Mumbai',
    stateCode: '27',
  };
}

function makeFormData(): InvoiceFormData {
  return {
    documentType: 'tax_invoice',
    clientId: 'client-1',
    placeOfSupply: '27',
    items: [{ description: 'Consulting', hsnSac: '9983', quantity: '1', unitRate: '10000', discountPercent: '', supplyTreatment: 'taxable', gstRatePercent: '18' }],
    notes: '',
    terms: '',
  };
}

function makeQuotation(): Quotation {
  return {
    id: 'quotation-1',
    quotationNumber: 'QTN-2025-0001',
    status: 'sent',
    clientId: 'client-1',
    clientSnapshot: CLIENT,
    items: [{ id: 'item-1', description: 'Design services', quantity: 1, unitRate: 10000, discountPercent: 0, total: 10000 }],
    notes: 'Quotation notes',
    subtotal: 10000,
    discountPercent: 0,
    discountAmount: 0,
    grandTotal: 10000,
    version: 1,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockGetFirebaseAuth.mockReturnValue({ currentUser: { uid: 'test-user', emailVerified: true } });
  await AsyncStorage.clear();
});

describe('business-profile invoice workflows', () => {
  test('blocks workflow actions when no profile exists', async () => {
    mockGetInvoiceById.mockResolvedValue({ id: 'inv1', status: 'draft' });

    await expect(createInvoiceWithBusinessProfile(makeFormData(), CLIENT)).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);
    await expect(updateInvoiceWithBusinessProfile('inv1', makeFormData(), CLIENT)).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);
    await expect(finalizeInvoiceWithBusinessProfile('inv1')).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);
    await expect(convertQuotationWithBusinessProfile(makeQuotation(), CLIENT, '27')).rejects.toBeInstanceOf(InvoiceBusinessProfileRequiredError);

    expect(mockCreateInvoice).not.toHaveBeenCalled();
    expect(mockUpdateInvoice).not.toHaveBeenCalled();
    expect(mockFinalizeInvoice).not.toHaveBeenCalled();
    expect(mockConvertQuotationToInvoice).not.toHaveBeenCalled();
  });

  test('uses saved business profile as supplier snapshot', async () => {
    await saveBusinessProfile(makeProfileData('regular'));
    mockCreateInvoice.mockResolvedValue({ id: 'inv1' });

    await createInvoiceWithBusinessProfile(makeFormData(), CLIENT);

    expect(mockCreateInvoice).toHaveBeenCalled();
    const args = mockCreateInvoice.mock.calls[0];
    expect(args[1]).toMatchObject({ businessName: 'AK Design Studio', gstin: '27AABCU9603R1ZM', stateCode: '27' });
    expect(args[3]).toBe('regular');
  });
});
