import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { Colors, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import { INDIA_STATE_CODES } from '../invoices/types';
import type { GSTRegistrationStatus } from '../invoices/types';
import BusinessProfileForm from './business-profile-form';
import {
  getBusinessProfile,
  saveBusinessProfile,
  updateBusinessProfile,
} from './business-profile-storage';
import type { BusinessProfile, BusinessProfileFormData } from './types';

const REGISTRATION_LABELS: Record<GSTRegistrationStatus, string> = {
  regular: 'Regular',
  composition: 'Composition',
  unregistered: 'Unregistered',
};

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'An unexpected error occurred. Please try again.';
}

function formDataFromProfile(
  profile: BusinessProfile
): BusinessProfileFormData {
  return {
    ownerName: profile.ownerName,
    businessName: profile.businessName,
    registrationStatus: profile.registrationStatus,
    gstin: profile.gstin ?? '',
    address: profile.address,
    stateCode: profile.stateCode,
  };
}

export default function BusinessProfileScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    getBusinessProfile()
      .then((result) => {
        if (!active) return;
        setProfile(result);
        setEditing(!result);
        setLoadError('');
      })
      .catch((error: unknown) => {
        if (active) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadToken]);

  async function handleSave(data: BusinessProfileFormData) {
    const saved = profile
      ? await updateBusinessProfile(data)
      : await saveBusinessProfile(data);
    setProfile(saved);
    setEditing(false);
  }

  function retryLoading() {
    setLoading(true);
    setLoadError('');
    setReloadToken((current) => current + 1);
  }

  const contentStyle = [
    styles.screen,
    { backgroundColor: theme.background },
  ];

  if (loading) {
    return (
      <View style={[contentStyle, styles.centered]}>
        <ActivityIndicator color={theme.accent} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          Loading business profile...
        </Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={contentStyle}>
        <View style={styles.content}>
          <Text style={[styles.heading, { color: theme.text }]}>
            Business profile
          </Text>
          <Text
            accessibilityRole="alert"
            style={[styles.error, { color: theme.accent }]}>
            {loadError}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={retryLoading}
            style={[styles.primaryButton, { backgroundColor: theme.accent }]}>
            <Text style={styles.primaryButtonText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (editing || !profile) {
    return (
      <View style={contentStyle}>
        <BusinessProfileForm
          initialValues={
            profile
              ? formDataFromProfile(profile)
              : {
                  ownerName: '',
                  businessName: '',
                  registrationStatus: '',
                  gstin: '',
                  address: '',
                  stateCode: '',
                }
          }
          onSubmit={handleSave}
          onCancel={profile ? () => setEditing(false) : undefined}
        />
      </View>
    );
  }

  const stateName =
    INDIA_STATE_CODES.find((state) => state.code === profile.stateCode)?.name ??
    profile.stateCode;

  return (
    <View style={contentStyle}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <Text style={[styles.heading, { color: theme.text }]}>
          Business profile
        </Text>
        <Text style={[styles.description, { color: theme.textSecondary }]}>
          Your saved business identity and GST registration details.
        </Text>

        <View
          style={[
            styles.detailsCard,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
            },
          ]}>
          <Detail label="Owner or contact" value={profile.ownerName} theme={theme} />
          <Detail label="Business name" value={profile.businessName} theme={theme} />
          <Detail
            label="GST registration"
            value={REGISTRATION_LABELS[profile.registrationStatus]}
            theme={theme}
          />
          <Detail label="GSTIN" value={profile.gstin} theme={theme} />
          <Detail label="Business address" value={profile.address} theme={theme} />
          <Detail
            label="State"
            value={`${stateName} (${profile.stateCode})`}
            theme={theme}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => setEditing(true)}
          style={[styles.primaryButton, { backgroundColor: theme.accent }]}>
          <Text style={styles.primaryButtonText}>Edit profile</Text>
        </Pressable>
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
    flexGrow: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingTop: Platform.OS === 'web' ? Spacing.six + Spacing.four : Spacing.five,
    paddingBottom: Spacing.six,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginTop: Spacing.two,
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
  detailsCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.four,
    marginBottom: Spacing.three,
    gap: Spacing.three,
  },
  detailRow: {
    gap: Spacing.one,
  },
  detailLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  detailValue: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.three,
  },
});
