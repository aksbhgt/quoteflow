import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { Reveal } from '@/components/ui/motion';
import { Colors, Fonts, MaxContentWidth, Spacing, Surfaces } from '@/constants/theme';
import {
  businessProfileFormDataFromRemote,
  BusinessProfileVersionConflictError,
  getExistingBusinessProfile,
  updateExistingBusinessProfile,
} from '@/features/auth/auth-service';
import { useAuth } from '@/features/auth/auth-context';
import { INDIA_STATE_CODES } from '../invoices/types';
import type { GSTRegistrationStatus } from '../invoices/types';
import { BusinessCard } from './business-card';
import BusinessProfileForm from './business-profile-form';
import { cacheBusinessProfile } from './business-profile-storage';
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

type Props = {
  /** Account actions shown after the profile, inside the same scroll area. */
  footer?: ReactNode;
};

export default function BusinessProfileScreen({ footer }: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const { user, syncLocalProfile } = useAuth();
  const userId = user?.uid;
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [profileVersion, setProfileVersion] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      try {
        if (!userId) throw new Error('Sign in to load your business profile.');
        const remoteProfile = await getExistingBusinessProfile();
        if (!remoteProfile) {
          throw new Error(
            'Your business profile is not available on the server. Complete account setup before editing it.'
          );
        }

        const cachedProfile = await cacheBusinessProfile(
          businessProfileFormDataFromRemote(remoteProfile)
        );
        if (!active) return;
        setProfile(cachedProfile);
        setProfileVersion(remoteProfile.version);
        setEditing(false);
        setLoadError('');
        syncLocalProfile(cachedProfile);
      } catch (error) {
        if (active) setLoadError(errorMessage(error));
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProfile();

    return () => {
      active = false;
    };
  }, [reloadToken, syncLocalProfile, userId]);

  async function handleSave(data: BusinessProfileFormData) {
    if (!user || profileVersion === null) {
      throw new Error('Your business profile could not be verified. Reload and try again.');
    }

    try {
      const updatedProfile = await updateExistingBusinessProfile(
        user.uid,
        profileVersion,
        data
      );
      const cachedProfile = await cacheBusinessProfile(
        businessProfileFormDataFromRemote(updatedProfile)
      );
      setProfile(cachedProfile);
      setProfileVersion(updatedProfile.version);
      setEditing(false);
      syncLocalProfile(cachedProfile);
    } catch (error) {
      if (!(error instanceof BusinessProfileVersionConflictError)) throw error;

      try {
        const latestProfile = await getExistingBusinessProfile();
        if (!latestProfile) {
          throw new Error('The server no longer has a business profile.');
        }
        const cachedProfile = await cacheBusinessProfile(
          businessProfileFormDataFromRemote(latestProfile)
        );
        setProfile(cachedProfile);
        setProfileVersion(latestProfile.version);
        syncLocalProfile(cachedProfile);
      } catch (refreshError) {
        throw new AggregateError(
          [error, refreshError],
          'The business profile changed elsewhere, but the latest version could not be loaded. Please try again.'
        );
      }

      throw new Error(
        'The business profile changed on another device. Your edits are still shown. Save again to apply them over the latest version, or cancel to review the latest profile.'
      );
    }
  }

  function retryLoading() {
    setLoading(true);
    setLoadError('');
    setReloadToken((current) => current + 1);
  }

  const contentStyle = [
    styles.screen,
  ];

  if (loading) {
    return (
      <ScrollView style={contentStyle} contentContainerStyle={styles.content}>
        <View style={styles.centered}>
          <ActivityIndicator color={theme.accent} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
            Loading business profile...
          </Text>
        </View>
        {footer}
      </ScrollView>
    );
  }

  if (loadError) {
    return (
      <View style={contentStyle}>
        <ScrollView contentContainerStyle={styles.content}>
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
          {footer}
        </ScrollView>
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

        <Reveal>
          <BusinessCard
            businessName={profile.businessName}
            ownerName={profile.ownerName}
            registration={REGISTRATION_LABELS[profile.registrationStatus]}
            gstin={profile.gstin}
            state={`${stateName} (${profile.stateCode})`}
            address={profile.address}
          />
        </Reveal>

        <Reveal index={1}>
        <View
          dataSet={{ qf: 'glass' }}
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
        </Reveal>

        <Pressable
          accessibilityRole="button"
          onPress={() => setEditing(true)}
          style={[styles.primaryButton, { backgroundColor: theme.accent }]}>
          <Text style={styles.primaryButtonText}>Edit profile</Text>
        </Pressable>
        {footer}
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
    paddingTop: Spacing.four,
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
    padding: Spacing.four,
    marginBottom: Spacing.three,
    gap: Spacing.three,
    ...Surfaces.glass,
    borderRadius: 20,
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
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    borderRadius: 14,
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
