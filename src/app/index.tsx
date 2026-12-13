import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';

export default function HomeScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const c = scheme === 'dark' ? Colors.dark : Colors.light;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.brand, { color: c.text }]}>quoteflow.</Text>
            <Text style={[styles.tagline, { color: c.textSecondary }]}>
              YOUR BUSINESS, IN GOOD ORDER.
            </Text>
          </View>
          <View style={[styles.avatar, { backgroundColor: c.backgroundSelected }]}>
            <Text style={[styles.avatarText, { color: c.text }]}>A</Text>
          </View>
        </View>

        <View style={styles.greeting}>
          <Text style={[styles.eyebrow, { color: c.accent }]}>YOUR WORKSPACE</Text>
          <Text style={[styles.heading, { color: c.text }]}>Good evening.</Text>
          <Text style={[styles.subtitle, { color: c.textSecondary }]}>
            Ready to take care of business?
          </Text>
        </View>

        <View style={[styles.balanceCard, { backgroundColor: '#202722' }]}>
          <Text style={styles.cardEyebrow}>QUOTE AND INVOICE MANAGEMENT</Text>
          <Text style={styles.cardHeading}>Everything starts</Text>
          <Text style={styles.cardHeading}>with a clear record.</Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardFooterText}>YOUR BUSINESS DESK</Text>
            <Text style={styles.cardMark}>Q.</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Create new</Text>
          <Text style={[styles.sectionCaption, { color: c.textSecondary }]}>
            DOCUMENTS
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Create quotation" onPress={() => router.navigate({ pathname: "/documents", params: { tab: "quotations" } })} style={({ pressed }) => [styles.actionCard, { backgroundColor: c.backgroundElement, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}>
            <Text style={[styles.actionSymbol, { color: c.accent }]}>＋</Text>
            <Text style={[styles.actionTitle, { color: c.text }]}>Quotation</Text>
            <Text style={[styles.actionDescription, { color: c.textSecondary }]}>
              Share an estimate with your client.
            </Text>
          </Pressable>

          <Pressable accessibilityRole="button" accessibilityLabel="Create invoice" onPress={() => router.navigate({ pathname: "/documents", params: { tab: "invoices" } })} style={({ pressed }) => [styles.actionCard, { backgroundColor: c.backgroundElement, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}>
            <Text style={[styles.actionSymbol, { color: c.accent }]}>＋</Text>
            <Text style={[styles.actionTitle, { color: c.text }]}>Invoice</Text>
            <Text style={[styles.actionDescription, { color: c.textSecondary }]}>
              Create a record of work billed.
            </Text>
          </Pressable>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Recent documents</Text>
          <Text style={[styles.sectionCaption, { color: c.textSecondary }]}>
            HISTORY
          </Text>
        </View>

        <View style={[styles.emptyState, { borderColor: c.border }]}>
          <View style={[styles.emptyIcon, { backgroundColor: c.backgroundSelected }]}>
            <Text style={[styles.emptyIconText, { color: c.text }]}>↗</Text>
          </View>
          <Text style={[styles.emptyTitle, { color: c.text }]}>A clean slate.</Text>
          <Text style={[styles.emptyDescription, { color: c.textSecondary }]}>
            Your quotations and invoices will appear here once you create them.
          </Text>
        </View>

        <Text style={[styles.footer, { color: c.muted }]}>
          QUOTEFLOW  ·  BUILT FOR BUSINESS
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 40,
    maxWidth: 700,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brand: {
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -1.2,
  },
  tagline: {
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 1.7,
    marginTop: 3,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '700',
  },
  greeting: {
    marginTop: 38,
    marginBottom: 24,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 10,
  },
  heading: {
    fontSize: 35,
    fontWeight: '700',
    letterSpacing: -1.5,
  },
  subtitle: {
    fontSize: 14,
    marginTop: 7,
  },
  balanceCard: {
    borderRadius: 5,
    padding: 24,
    minHeight: 190,
    justifyContent: 'center',
  },
  cardEyebrow: {
    color: '#D2C8B8',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.8,
    marginBottom: 20,
  },
  cardHeading: {
    color: '#F7F5F0',
    fontSize: 25,
    fontWeight: '600',
    letterSpacing: -0.7,
  },
  cardFooter: {
    marginTop: 24,
    paddingTop: 13,
    borderTopWidth: 1,
    borderTopColor: '#555A52',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardFooterText: {
    color: '#C0BBAE',
    fontSize: 9,
    letterSpacing: 1.5,
  },
  cardMark: {
    color: '#D17B5E',
    fontSize: 20,
    fontWeight: '800',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: 34,
    marginBottom: 15,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  sectionCaption: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  actionCard: {
    flex: 1,
    minHeight: 140,
    borderWidth: 1,
    borderRadius: 5,
    padding: 16,
  },
  actionSymbol: {
    fontSize: 25,
    marginBottom: 13,
  },
  actionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  actionDescription: {
    fontSize: 11,
    lineHeight: 17,
    marginTop: 6,
  },
  emptyState: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 5,
    padding: 25,
    alignItems: 'center',
  },
  emptyIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  emptyIconText: {
    fontSize: 20,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptyDescription: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 250,
  },
  footer: {
    textAlign: 'center',
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 1.5,
    marginTop: 35,
  },
});
