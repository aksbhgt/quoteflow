import { useRouter } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandLogo } from '@/components/brand-logo';
import { AmbientBackground } from '@/components/ui/ambient-background';
import { Colors, Fonts, Spacing, Surfaces } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { getAuthRouteState } from '@/features/auth/auth-state';
import { PRIVACY_POLICY_LAST_UPDATED } from '@/features/legal/privacy-policy-content';

type Section = {
  number: string;
  title: string;
  body: string;
};

const SECTIONS: Section[] = [
  {
    number: '01',
    title: 'Who we are',
    body: 'QuoteFlow is a business app for managing clients, quotations, and invoice drafts. This policy explains what data we collect, why we collect it, and what happens when you close your account.',
  },
  {
    number: '02',
    title: 'Services we use',
    body: 'QuoteFlow uses Firebase Authentication for sign-in and account identity verification. QuoteFlow uses MongoDB Atlas to store application data (such as account records, business profile, clients, quotations, and invoice drafts). The app is delivered as a web/mobile experience (including PWA support on web).',
  },
  {
    number: '03',
    title: 'Data we collect',
    body: 'Account data: email address and Firebase user identifier (UID), plus authentication/session status needed to keep you signed in. Business profile data you provide: owner name, business name, registration/GST details (if provided), address, and state code. Business records you create: client details, quotation details, invoice draft details, and related metadata needed to operate the service. Technical data: basic app/network requests required to provide the service; we do not sell personal data.',
  },
  {
    number: '04',
    title: 'How we use data',
    body: 'We use your data to authenticate you, provision and secure your account, store and show your business records, generate documents you request (such as quotations/invoice drafts), and protect service integrity (including idempotency/conflict handling).',
  },
  {
    number: '05',
    title: 'Account closure and deletion requests',
    body: 'You can request account closure from Settings (signed-in, with explicit confirmation). When account closure is completed: your QuoteFlow account is closed and API access is denied; Firebase sign-in is disabled and refresh tokens are revoked; and personal business profile information is removed/anonymized from active use where appropriate. Account closure is designed to be idempotent and safe to retry.',
  },
  {
    number: '06',
    title: 'Financial and legal record retention',
    body: 'Quotations, invoices, statutory numbering, and legally required financial/audit records are retained for legal, tax, accounting, fraud-prevention, and audit purposes. These records are not silently deleted when an account is closed. Where required, retained records may remain associated with internal account identifiers and preserved document snapshots.',
  },
  {
    number: '07',
    title: 'Data security',
    body: 'We use authenticated API access (Firebase ID tokens), server-side authorization, and controlled database access. No system is perfectly secure, but we take reasonable measures to protect account and business data.',
  },
  {
    number: '08',
    title: 'Your choices and requests',
    body: 'You can update your business profile in the app, export/download documents you create, and request account closure in Settings. For privacy or data requests, contact the app administrator/support channel configured for your deployment.',
  },
];

function PolicySection({
  section,
  theme,
  isLast,
  compact,
}: {
  section: Section;
  theme: typeof Colors.light;
  isLast: boolean;
  compact: boolean;
}) {
  return (
    <View
      style={[
        styles.section,
        compact && styles.sectionCompact,
        !isLast && { borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
      ]}
    >
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionNumber, { color: theme.accent }]}>{section.number}</Text>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>
          {section.title}
        </Text>
      </View>
      <Text style={[styles.body, !compact && styles.bodyIndented, { color: theme.textSecondary }]}>{section.body}</Text>
    </View>
  );
}

export default function PrivacyPolicyScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { isLoading, user, accountStatus } = useAuth();
  const isCompact = width < 720;
  const contentMaxWidth = isCompact ? undefined : 860;

  function goBack() {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    const routeState = getAuthRouteState(isLoading, user, accountStatus);
    if (routeState === 'app') router.replace('/(app)');
    else if (routeState === 'bootstrap') router.replace('/bootstrap-profile');
    else router.replace('/auth/sign-in');
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
      <AmbientBackground />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.page, { maxWidth: contentMaxWidth }]}>
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={goBack}
              style={({ pressed }) => [
                styles.backButton,
                {
                  borderColor: theme.outline,
                  backgroundColor: theme.backgroundElement,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Text style={[styles.backButtonText, { color: theme.text }]}>← Back</Text>
            </Pressable>
            <View style={styles.brandMark}>
              <BrandLogo size={28} />
              <Text style={[styles.brandName, { color: theme.accent }]}>quoteflow.</Text>
            </View>
          </View>

          <View style={styles.hero}>
            <Text style={[styles.eyebrow, { color: theme.accent }]}>LEGAL &amp; PRIVACY</Text>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              Privacy Policy
            </Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
              How QuoteFlow collects, uses, and protects your business information.
            </Text>
            <View style={[styles.metaPill, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
              <Text style={[styles.metaLabel, { color: theme.textSecondary }]}>Last updated</Text>
              <Text style={[styles.metaValue, { color: theme.text }]}>{PRIVACY_POLICY_LAST_UPDATED}</Text>
            </View>
          </View>

          <View
            style={[
              styles.documentCard,
              {
                backgroundColor: theme.backgroundElement,
                borderColor: theme.outlineSoft,
              },
            ]}
          >
            <View style={[styles.documentHeader, { borderBottomColor: theme.border }]}>
              <Text style={[styles.documentHeaderTitle, { color: theme.text }]}>Policy details</Text>
              <Text style={[styles.documentHeaderMeta, { color: theme.textSecondary }]}>
                8 sections
              </Text>
            </View>

            {SECTIONS.map((section, index) => (
              <PolicySection
                key={section.number}
                section={section}
                theme={theme}
                compact={isCompact}
                isLast={index === SECTIONS.length - 1}
              />
            ))}
          </View>

          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            <Text style={[styles.footerBrand, { color: theme.accent }]}>QuoteFlow</Text>
            <Text style={[styles.footerText, { color: theme.textSecondary }]}>
              Quotations, clients, and GST-ready invoice drafts.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six,
  },
  page: {
    width: '100%',
    alignSelf: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    marginBottom: Spacing.four,
    flexWrap: 'wrap',
  },
  backButton: {
    minHeight: 42,
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 14,
    fontWeight: '600',
  },
  brandMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandName: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  hero: {
    marginBottom: Spacing.four,
    paddingHorizontal: 4,
  },
  eyebrow: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1.8,
    marginBottom: Spacing.two,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 42,
    lineHeight: 48,
    fontWeight: '700',
    letterSpacing: -1.2,
    marginBottom: Spacing.two,
  },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    lineHeight: 26,
    maxWidth: 640,
    marginBottom: Spacing.three,
  },
  metaPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 999,
  },
  metaLabel: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    fontWeight: '500',
  },
  metaValue: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    fontWeight: '700',
  },
  documentCard: {
    borderWidth: 1,
    borderRadius: 24,
    overflow: 'hidden',
    boxShadow: Surfaces.glass.boxShadow,
  },
  documentHeader: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  documentHeaderTitle: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  documentHeaderMeta: {
    fontFamily: Fonts.sans,
    fontSize: 13,
  },
  section: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
  },
  sectionCompact: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    marginBottom: Spacing.two,
  },
  sectionNumber: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 4,
    minWidth: 24,
  },
  heading: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 26,
  },
  bodyIndented: {
    paddingLeft: 40,
  },
  footer: {
    marginTop: Spacing.five,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    gap: 4,
  },
  footerBrand: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  footerText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
});
