import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Fonts, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { getAuthRouteState } from '@/features/auth/auth-state';
import { PRIVACY_POLICY_LAST_UPDATED } from '@/features/legal/privacy-policy-content';

function Section({ title, body, theme }: { title: string; body: string; theme: typeof Colors.light }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.heading, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{body}</Text>
    </View>
  );
}

export default function PrivacyPolicyScreen() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const router = useRouter();
  const { isLoading, user, accountStatus } = useAuth();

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
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="button"
          onPress={goBack}
          style={[styles.backButton, { borderColor: theme.outline, backgroundColor: theme.backgroundElement }]}>
          <Text style={[styles.backButtonText, { color: theme.text }]}>← Back</Text>
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>Privacy Policy</Text>
        <Text style={[styles.meta, { color: theme.textSecondary }]}>Last updated: {PRIVACY_POLICY_LAST_UPDATED}</Text>

        <Section theme={theme} title="Who we are" body="QuoteFlow is a business app for managing clients, quotations, and invoice drafts. This policy explains what data we collect, why we collect it, and what happens when you close your account." />
        <Section theme={theme} title="Services we use" body="QuoteFlow uses Firebase Authentication for sign-in and account identity verification. QuoteFlow uses MongoDB Atlas to store application data (such as account records, business profile, clients, quotations, and invoice drafts). The app is delivered as a web/mobile experience (including PWA support on web)." />
        <Section theme={theme} title="Data we collect" body="Account data: email address and Firebase user identifier (UID), plus authentication/session status needed to keep you signed in. Business profile data you provide: owner name, business name, registration/GST details (if provided), address, and state code. Business records you create: client details, quotation details, invoice draft details, and related metadata needed to operate the service. Technical data: basic app/network requests required to provide the service; we do not sell personal data." />
        <Section theme={theme} title="How we use data" body="We use your data to authenticate you, provision and secure your account, store and show your business records, generate documents you request (such as quotations/invoice drafts), and protect service integrity (including idempotency/conflict handling)." />
        <Section theme={theme} title="Account closure and deletion requests" body="You can request account closure from Settings (signed-in, with explicit confirmation). When account closure is completed: your QuoteFlow account is closed and API access is denied; Firebase sign-in is disabled and refresh tokens are revoked; and personal business profile information is removed/anonymized from active use where appropriate. Account closure is designed to be idempotent and safe to retry." />
        <Section theme={theme} title="Financial and legal record retention" body="Quotations, invoices, statutory numbering, and legally required financial/audit records are retained for legal, tax, accounting, fraud-prevention, and audit purposes. These records are not silently deleted when an account is closed. Where required, retained records may remain associated with internal account identifiers and preserved document snapshots." />
        <Section theme={theme} title="Data security" body="We use authenticated API access (Firebase ID tokens), server-side authorization, and controlled database access. No system is perfectly secure, but we take reasonable measures to protect account and business data." />
        <Section theme={theme} title="Your choices and requests" body="You can update your business profile in the app, export/download documents you create, and request account closure in Settings. For privacy or data requests, contact the app administrator/support channel configured for your deployment." />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  title: { fontFamily: Fonts.sans, fontSize: 28, fontWeight: '700' },
  meta: { fontFamily: Fonts.sans, fontSize: 13 },
  section: { gap: 6 },
  heading: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: '700' },
  body: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 21 },
  backButton: {
    alignSelf: 'flex-start',
    minHeight: 40,
    paddingHorizontal: Spacing.two,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: { fontFamily: Fonts.sans, fontSize: 14, fontWeight: '600' },
});
