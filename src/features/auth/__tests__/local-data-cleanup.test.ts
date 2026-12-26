import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  LEGACY_BUSINESS_DATA_KEYS,
  clearAccountScopedBusinessData,
  clearLegacyBusinessData,
  clearUserLocalBusinessData,
} from '../local-data-cleanup';

describe('local data cleanup', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('clears only the target account scoped keys and preserves other accounts', async () => {
    await AsyncStorage.multiSet([
      ['@quoteflow/accounts/user-a/business_profile', JSON.stringify({ ownerName: 'A' })],
      ['@quoteflow/accounts/user-a/clients', JSON.stringify([{ id: 'c1' }])],
      ['@quoteflow/accounts/user-b/business_profile', JSON.stringify({ ownerName: 'B' })],
      ['@quoteflow/some-preference', 'keep-me'],
    ]);

    const result = await clearAccountScopedBusinessData('user-a');

    expect(result.errors).toEqual([]);
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-a/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-a/clients')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-b/business_profile')).toBe(
      JSON.stringify({ ownerName: 'B' })
    );
    expect(await AsyncStorage.getItem('@quoteflow/some-preference')).toBe('keep-me');
  });

  it('clears legacy global business-data keys but preserves app preferences', async () => {
    await AsyncStorage.multiSet([
      ['@quoteflow/business_profile', JSON.stringify({ ownerName: 'Legacy' })],
      ['@quoteflow/clients', JSON.stringify([{ id: 'c1' }])],
      ['@quoteflow/quotations', JSON.stringify([{ id: 'q1' }])],
      ['@quoteflow/quotation_sequence', '7'],
      ['@quoteflow/invoices', JSON.stringify([{ id: 'i1' }])],
      ['@quoteflow/invoice_sequence', JSON.stringify({ '2026-27': 2 })],
      ['@quoteflow/theme-preference', 'dark'],
      ['unrelated-key', 'keep'],
    ]);

    const result = await clearLegacyBusinessData();

    expect(result.errors).toEqual([]);
    for (const key of LEGACY_BUSINESS_DATA_KEYS) {
      expect(await AsyncStorage.getItem(key)).toBeNull();
    }
    expect(await AsyncStorage.getItem('@quoteflow/theme-preference')).toBe('dark');
    expect(await AsyncStorage.getItem('unrelated-key')).toBe('keep');
  });

  it('clears account and legacy business data for logout/account deletion', async () => {
    await AsyncStorage.multiSet([
      ['@quoteflow/accounts/user-a/business_profile', JSON.stringify({ ownerName: 'A' })],
      ['@quoteflow/accounts/user-b/business_profile', JSON.stringify({ ownerName: 'B' })],
      ['@quoteflow/clients', JSON.stringify([{ id: 'legacy-client' }])],
      ['@quoteflow/theme-preference', 'light'],
    ]);

    const result = await clearUserLocalBusinessData('user-a');

    expect(result.errors).toEqual([]);
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-a/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/clients')).toBeNull();
    // Other account's namespaced data is not touched by this user-scoped cleanup.
    expect(await AsyncStorage.getItem('@quoteflow/accounts/user-b/business_profile')).toBe(
      JSON.stringify({ ownerName: 'B' })
    );
    expect(await AsyncStorage.getItem('@quoteflow/theme-preference')).toBe('light');
  });

  it('is safe when there is nothing to clear', async () => {
    const result = await clearUserLocalBusinessData('missing-user');
    expect(result.errors).toEqual([]);
  });

  it('reports storage failures without throwing and falls back to per-key removal', async () => {
    await AsyncStorage.multiSet([
      ['@quoteflow/business_profile', JSON.stringify({ ownerName: 'Legacy' })],
      ['@quoteflow/clients', JSON.stringify([{ id: 'c1' }])],
    ]);

    const multiRemoveSpy = jest
      .spyOn(AsyncStorage, 'multiRemove')
      .mockRejectedValueOnce(new Error('disk full'));

    const result = await clearLegacyBusinessData();

    expect(multiRemoveSpy).toHaveBeenCalled();
    expect(result.errors).toEqual([]);
    expect(await AsyncStorage.getItem('@quoteflow/business_profile')).toBeNull();
    expect(await AsyncStorage.getItem('@quoteflow/clients')).toBeNull();
  });

  it('returns errors when both multiRemove and per-key removal fail', async () => {
    await AsyncStorage.setItem('@quoteflow/business_profile', JSON.stringify({ ownerName: 'Legacy' }));

    const multi = jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('disk full'));
    const remove = jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValue(new Error('remove failed'));

    const result = await clearLegacyBusinessData();

    expect(result.clearedKeys).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);

    multi.mockRestore();
    remove.mockRestore();
  });

  it('falls back to known profile key when key enumeration fails', async () => {
    await AsyncStorage.setItem(
      '@quoteflow/accounts/user-a/business_profile',
      JSON.stringify({ ownerName: 'A' })
    );
    const spy = jest.spyOn(AsyncStorage, 'getAllKeys').mockRejectedValueOnce(new Error('keys failed'));

    const result = await clearAccountScopedBusinessData('user-a');

    // It should attempt the known fallback key and not surface errors when removal succeeds.
    expect(result.errors).toEqual([]);
    expect(result.clearedKeys).toContain('@quoteflow/accounts/user-a/business_profile');
    spy.mockRestore();
  });
});
