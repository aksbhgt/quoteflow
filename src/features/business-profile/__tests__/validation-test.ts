import type { BusinessProfileFormData } from '../types';
import {
  normalizeBusinessProfileFormData,
  validateBusinessProfileForm,
} from '../validation';

function makeFormData(
  overrides: Partial<BusinessProfileFormData> = {}
): BusinessProfileFormData {
  return {
    ownerName: 'Amit Kumar',
    businessName: 'AK Design Studio',
    registrationStatus: 'regular',
    gstin: '27AABCU9603R1ZM',
    address: '123 Main Street, Mumbai',
    stateCode: '',
    ...overrides,
  };
}

describe('normalizeBusinessProfileFormData', () => {
  test('trims profile fields and uppercases GSTIN', () => {
    expect(
      normalizeBusinessProfileFormData(
        makeFormData({
          ownerName: '  Amit Kumar ',
          businessName: ' AK Design Studio ',
          gstin: ' 27aabcu9603r1zm ',
          address: ' 123 Main Street ',
          stateCode: ' 27 ',
        })
      )
    ).toEqual(
      makeFormData({
        ownerName: 'Amit Kumar',
        businessName: 'AK Design Studio',
        gstin: '27AABCU9603R1ZM',
        address: '123 Main Street',
        stateCode: '27',
      })
    );
  });
});

describe('validateBusinessProfileForm', () => {
  test('accepts a registered profile and derives state from GSTIN', () => {
    expect(validateBusinessProfileForm(makeFormData())).toEqual({});
  });

  test('accepts an explicitly entered state matching the GSTIN', () => {
    expect(
      validateBusinessProfileForm(makeFormData({ stateCode: '27' }))
    ).toEqual({});
  });

  test('rejects a state code that disagrees with the GSTIN', () => {
    expect(
      validateBusinessProfileForm(makeFormData({ stateCode: '29' })).stateCode
    ).toBe('State code must match the GSTIN.');
  });

  test('rejects a malformed GSTIN', () => {
    expect(
      validateBusinessProfileForm(makeFormData({ gstin: '27INVALID' })).gstin
    ).toContain('GSTIN must be 15 characters');
  });

  test.each(['regular', 'composition'] as const)(
    'requires GSTIN for %s registration',
    (registrationStatus) => {
      expect(
        validateBusinessProfileForm(
          makeFormData({ registrationStatus, gstin: '' })
        ).gstin
      ).toBe('GSTIN is required for GST-registered businesses.');
    }
  );

  test('does not require GSTIN for an unregistered business', () => {
    expect(
      validateBusinessProfileForm(
        makeFormData({
          registrationStatus: 'unregistered',
          gstin: '',
          stateCode: '27',
        })
      )
    ).toEqual({});
  });

  test('requires identity, address, and a state when one cannot be derived', () => {
    const errors = validateBusinessProfileForm(
      makeFormData({
        ownerName: ' ',
        businessName: '',
        registrationStatus: '',
        gstin: '',
        address: '',
        stateCode: '',
      })
    );

    expect(errors).toMatchObject({
      ownerName: 'Owner or contact name is required.',
      businessName: 'Business or trade name is required.',
      registrationStatus: 'Select a GST registration status.',
      address: 'Business address is required.',
      stateCode: 'State code is required unless derived from a valid GSTIN.',
    });
  });

  test('rejects an unrecognized separately entered state code', () => {
    expect(
      validateBusinessProfileForm(
        makeFormData({
          registrationStatus: 'unregistered',
          gstin: '',
          stateCode: '99',
        })
      ).stateCode
    ).toBe('Enter a recognized Indian state/UT code.');
  });
});
