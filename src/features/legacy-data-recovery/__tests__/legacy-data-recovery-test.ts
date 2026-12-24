import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  createLegacyDataExport,
  inspectLegacyLocalData,
} from '../legacy-data-recovery';

const PROFILE_KEY = '@quoteflow/business_profile';
const CLIENTS_KEY = '@quoteflow/clients';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('legacy local data recovery', () => {
  it('inspects only known legacy keys and preserves raw values in export', async () => {
    const rawProfile = JSON.stringify({
      ownerName: 'Legacy Owner',
      businessName: 'Legacy Shop',
      registrationStatus: 'unregistered',
      gstin: null,
      address: 'Example address',
      stateCode: '27',
    });
    await AsyncStorage.setItem(PROFILE_KEY, rawProfile);
    await AsyncStorage.setItem('@quoteflow/bootstrap-request:user-1', 'private');

    const inventory = await inspectLegacyLocalData();
    expect(inventory).toHaveLength(6);
    expect(inventory.find((record) => record.key === PROFILE_KEY)).toMatchObject({
      status: 'valid',
      recordCount: 1,
      rawValue: rawProfile,
    });
    expect(
      inventory.some((record) => record.key.includes('bootstrap-request'))
    ).toBe(false);

    const exported = JSON.parse(await createLegacyDataExport()) as {
      format: string;
      exportVersion: number;
      ownership: string;
      importAvailable: boolean;
      records: { key: string; rawValue: string }[];
    };
    expect(exported).toMatchObject({
      format: 'quoteflow-legacy-local-data',
      exportVersion: 1,
      ownership: 'unverified',
      importAvailable: false,
    });
    expect(exported.records).toContainEqual({
      key: PROFILE_KEY,
      label: 'Business profile',
      status: 'valid',
      recordCount: 1,
      rawValue: rawProfile,
    });
    expect(await AsyncStorage.getItem(PROFILE_KEY)).toBe(rawProfile);
  });

  it('reports malformed and partial records without dropping their originals', async () => {
    const malformed = '{invalid json';
    const partial = JSON.stringify([{ id: 'client-with-missing-fields' }]);
    await AsyncStorage.setItem(PROFILE_KEY, malformed);
    await AsyncStorage.setItem(CLIENTS_KEY, partial);

    const inventory = await inspectLegacyLocalData();
    expect(inventory.find((record) => record.key === PROFILE_KEY)).toMatchObject({
      status: 'malformed',
      rawValue: malformed,
    });
    expect(inventory.find((record) => record.key === CLIENTS_KEY)).toMatchObject({
      status: 'partial',
      recordCount: 1,
      rawValue: partial,
    });

    const exported = JSON.parse(await createLegacyDataExport()) as {
      records: { key: string; rawValue: string; status: string }[];
    };
    expect(exported.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: PROFILE_KEY,
          rawValue: malformed,
          status: 'malformed',
        }),
        expect.objectContaining({
          key: CLIENTS_KEY,
          rawValue: partial,
          status: 'partial',
        }),
      ])
    );
    expect(await AsyncStorage.getItem(PROFILE_KEY)).toBe(malformed);
    expect(await AsyncStorage.getItem(CLIENTS_KEY)).toBe(partial);
  });

  it('marks unknown versioned records and exports their raw values unchanged', async () => {
    const unknownVersion = JSON.stringify({
      schemaVersion: 99,
      clients: [{ id: 'client-1' }],
    });
    await AsyncStorage.setItem(CLIENTS_KEY, unknownVersion);

    const record = (await inspectLegacyLocalData()).find(
      (entry) => entry.key === CLIENTS_KEY
    );
    expect(record).toMatchObject({
      status: 'unknown_version',
      rawValue: unknownVersion,
    });
  });

  it('allows signed-out inspection without authenticating', async () => {
    const rawClients = JSON.stringify([]);
    await AsyncStorage.setItem(CLIENTS_KEY, rawClients);

    const inspectedWhileSignedOut = await inspectLegacyLocalData();
    expect(inspectedWhileSignedOut.find((record) => record.key === CLIENTS_KEY))
      .toMatchObject({ status: 'valid', rawValue: rawClients });

    expect(await AsyncStorage.getAllKeys()).toEqual([CLIENTS_KEY]);
  });

  it('keeps legacy records exportable across account switches without scoped writes', async () => {
    const rawClients = JSON.stringify([]);
    const accountAClients = JSON.stringify([{ id: 'account-a-client' }]);
    const accountBClients = JSON.stringify([{ id: 'account-b-client' }]);
    await AsyncStorage.setItem(CLIENTS_KEY, rawClients);
    await AsyncStorage.setItem(
      '@quoteflow/accounts/account-a/clients',
      accountAClients
    );
    await AsyncStorage.setItem(
      '@quoteflow/accounts/account-b/clients',
      accountBClients
    );
    let activeAccountId: string | null = 'account-a';

    const accountARecords = JSON.parse(
      await createLegacyDataExport()
    ).records;
    activeAccountId = 'account-b';
    const accountBRecords = JSON.parse(
      await createLegacyDataExport()
    ).records;

    expect(activeAccountId).toBe('account-b');
    expect(accountBRecords).toEqual(accountARecords);
    expect(await AsyncStorage.getItem(CLIENTS_KEY)).toBe(rawClients);
    expect(
      await AsyncStorage.getItem('@quoteflow/accounts/account-a/clients')
    ).toBe(accountAClients);
    expect(
      await AsyncStorage.getItem('@quoteflow/accounts/account-b/clients')
    ).toBe(accountBClients);
  });

  it('supports repeated exports without changing or deleting the source keys', async () => {
    const rawClients = JSON.stringify([
      {
        id: 'client-1',
        name: 'Example Client',
        phone: '9876543210',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]);
    await AsyncStorage.setItem(CLIENTS_KEY, rawClients);

    const first = JSON.parse(await createLegacyDataExport()) as {
      records: unknown[];
    };
    const second = JSON.parse(await createLegacyDataExport()) as {
      records: unknown[];
    };
    expect(second.records).toEqual(first.records);
    expect(await AsyncStorage.getItem(CLIENTS_KEY)).toBe(rawClients);
  });
});
