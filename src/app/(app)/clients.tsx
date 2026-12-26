import { AmbientBackground } from '@/components/ui/ambient-background';

import { Reveal, ScreenTransition } from '@/components/ui/motion';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useColorScheme,
} from 'react-native';

import { Colors, Fonts, MaxContentWidth, Spacing, Surfaces } from '@/constants/theme';
import ClientForm from '@/features/clients/client-form';
import {
    createClient,
    deleteClient,
    getClientApiErrorMessage,
    getClients,
    updateClient,
} from '@/features/clients/client-storage';
import type { Client, ClientFormData } from '@/features/clients/types';

type ScreenMode = 'list' | 'add' | 'details' | 'edit';

export default function ClientsRoute() {
  return (
    <View style={{ flex: 1, backgroundColor: Colors.light.background }}>
      <AmbientBackground />
      <ScreenTransition>
        <ClientsScreen />
      </ScreenTransition>
    </View>
  );
}

function ClientsScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [mode, setMode] = useState<ScreenMode>('list');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadClients = useCallback(async () => {
    try {
      setError('');
      const result = await getClients();
      setClients(result);
    } catch {
      setError('Could not load clients. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadClients();
  }, [loadClients]);

  const filteredClients = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return clients;

    return clients.filter((client) =>
      [
        client.name,
        client.phone,
        client.businessName ?? '',
        client.email ?? '',
      ].some((value) => value.toLowerCase().includes(query))
    );
  }, [clients, search]);

  async function handleCreate(data: ClientFormData) {
    try {
      setSaving(true);
      await createClient(data);
      await loadClients();
      setMode('list');
    } catch {
      Alert.alert('Error', 'Could not save this client. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(data: ClientFormData) {
    if (!selectedClient) return;

    try {
      setSaving(true);
      const updated = await updateClient(selectedClient.id, data, selectedClient.version);
      await loadClients();
      setSelectedClient(updated);
      setMode('details');
    } catch (error) {
      Alert.alert('Error', getClientApiErrorMessage(error, 'Could not update this client. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  function handleDelete() {
    if (!selectedClient) return;

    Alert.alert(
      'Delete client?',
      `Are you sure you want to delete ${selectedClient.name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteClient(selectedClient.id, selectedClient.version);
              await loadClients();
              setSelectedClient(null);
              setMode('list');
            } catch (error) {
              Alert.alert('Error', getClientApiErrorMessage(error, 'Could not delete this client.'));
            }
          },
        },
      ]
    );
  }

  function openDetails(client: Client) {
    setSelectedClient(client);
    setMode('details');
  }

  function openEdit() {
    if (selectedClient) setMode('edit');
  }

  function goBack() {
    setError('');
    if (mode === 'edit') {
      setMode('details');
    } else {
      setSelectedClient(null);
      setMode('list');
    }
  }

  const contentStyle = [
    styles.screen,
  ];

  if (mode === 'add') {
    return (
      <View style={contentStyle}>
        <View style={styles.content}>
          <ClientForm
            onSubmit={handleCreate}
            onCancel={goBack}
            submitLabel={saving ? 'Saving...' : 'Save client'}
          />
        </View>
      </View>
    );
  }

  if (mode === 'edit' && selectedClient) {
    const initialValues: ClientFormData = {
      name: selectedClient.name,
      phone: selectedClient.phone,
      businessName: selectedClient.businessName ?? '',
      email: selectedClient.email ?? '',
      gstin: selectedClient.gstin ?? '',
      billingAddress: selectedClient.billingAddress ?? '',
    };

    return (
      <View style={contentStyle}>
        <View style={styles.content}>
          <ClientForm
            initialValues={initialValues}
            onSubmit={handleUpdate}
            onCancel={goBack}
            submitLabel={saving ? 'Updating...' : 'Update client'}
          />
        </View>
      </View>
    );
  }

  if (mode === 'details' && selectedClient) {
    return (
      <View style={contentStyle}>
        <ScrollView contentContainerStyle={styles.content}>
          <Pressable onPress={goBack}>
            <Text style={[styles.backText, { color: theme.accent }]}>
              ← Back to clients
            </Text>
          </Pressable>

          <Text style={[styles.heading, { color: theme.text }]}>
            {selectedClient.name}
          </Text>

          <Text style={[styles.description, { color: theme.textSecondary }]}>
            Client details
          </Text>

          <View style={[
            styles.detailsCard,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.outlineSoft,
            },
          ]}>
            <Detail label="Phone" value={selectedClient.phone} theme={theme} />
            <Detail label="Business" value={selectedClient.businessName} theme={theme} />
            <Detail label="Email" value={selectedClient.email} theme={theme} />
            <Detail label="GSTIN" value={selectedClient.gstin} theme={theme} />
            <Detail label="Billing address" value={selectedClient.billingAddress} theme={theme} />
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={openEdit}
              style={[styles.actionButton, { backgroundColor: theme.accent }]}>
              <Text style={styles.primaryButtonText}>Edit client</Text>
            </Pressable>

            <Pressable
              onPress={handleDelete}
              style={[styles.actionButton, { borderColor: theme.accent, borderWidth: 1 }]}>
              <Text style={{ color: theme.accent, fontWeight: '600' }}>
                Delete client
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={contentStyle}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        <Text style={[styles.heading, { color: theme.text }]}>Clients</Text>

        <Text style={[styles.description, { color: theme.textSecondary }]}>
          Keep your customer information organised.
        </Text>

        <Pressable
          onPress={() => setMode('add')}
          style={[styles.addButton, { backgroundColor: theme.accent }]}>
          <Text style={styles.primaryButtonText}>+ Add new client</Text>
        </Pressable>

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, phone or business..."
          placeholderTextColor={theme.placeholder}
          style={[
            styles.searchInput,
            {
              color: theme.text,
              backgroundColor: theme.backgroundElement,
              borderColor: theme.outlineSoft,
            },
          ]}
        />

        {error ? (
          <Pressable onPress={() => void loadClients()}>
            <Text style={{ color: theme.accent, marginBottom: Spacing.three }}>
              {error} Tap to retry.
            </Text>
          </Pressable>
        ) : null}

        {loading ? (
          <ActivityIndicator color={theme.accent} style={styles.loader} />
        ) : filteredClients.length === 0 ? (
          <View style={[
            styles.emptyCard,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.outlineSoft,
            },
          ]}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {clients.length === 0 ? 'No clients yet' : 'No matching clients'}
            </Text>
            <Text style={[styles.emptyDescription, { color: theme.textSecondary }]}>
              {clients.length === 0
                ? 'Add your first client to start organising customer details.'
                : 'Try searching with another name, phone number or business.'}
            </Text>
          </View>
        ) : (
          <View style={styles.clientList}>
            {filteredClients.map((client, index) => (
              <Reveal key={client.id} index={index}>
              <Pressable
                accessibilityRole="button"
                dataSet={{ qf: 'lift glass' }}
                onPress={() => openDetails(client)}
                style={[
                  styles.clientCard,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.outlineSoft,
                  },
                ]}>
                <View style={styles.clientInfo}>
                  <Text style={[styles.clientName, { color: theme.text }]}>
                    {client.name}
                  </Text>
                  <Text style={[styles.clientSecondary, { color: theme.textSecondary }]}>
                    {client.businessName || client.phone}
                  </Text>
                  {client.businessName ? (
                    <Text style={[styles.clientSecondary, { color: theme.textSecondary }]}>
                      {client.phone}
                    </Text>
                  ) : null}
                </View>
                <Text style={{ color: theme.muted }}>›</Text>
              </Pressable>
              </Reveal>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Detail({
  label,
  value,
  theme,
}: {
  label: string;
  value: string | null;
  theme: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: theme.textSecondary }]}>
        {label}
      </Text>
      <Text style={[styles.detailValue, { color: theme.text }]}>
        {value || 'Not provided'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: Spacing.three,
  },
  content: {
    flex:1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingTop: Spacing.five,
    paddingBottom: Spacing.six,
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: Spacing.two,
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: Spacing.four,
  },
  addButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.three,
    borderRadius: 14,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  searchInput: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginBottom: Spacing.four,
    borderRadius: 14,
  },
  emptyCard: {
    borderWidth: 1,
    padding: Spacing.four,
    alignItems: 'center',
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
  },
  emptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  emptyDescription: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  loader: {
    marginTop: Spacing.five,
  },
  clientList: {
    gap: Spacing.two,
  },
  clientCard: {
    borderWidth: 1,
    padding: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
  },
  clientInfo: {
    flex: 1,
    gap: Spacing.one,
  },
  clientName: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '600',
  },
  clientSecondary: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  backText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: Spacing.four,
  },
  detailsCard: {
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    borderRadius: 18,
    boxShadow: Surfaces.glass.boxShadow,
  },
  detailRow: {
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#88888855',
  },
  detailLabel: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginBottom: Spacing.one,
  },
  detailValue: {
    fontFamily: Fonts.sans,
    fontSize: 15,
  },
  actions: {
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  actionButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
});

