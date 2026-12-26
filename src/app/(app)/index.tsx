import { useRouter } from "expo-router";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BrandLogo } from "@/components/brand-logo";
import { AmbientBackground } from "@/components/ui/ambient-background";
import { Reveal, ScreenTransition } from "@/components/ui/motion";
import { Colors, Fonts, Surfaces } from "@/constants/theme";
import { useAuth } from "@/features/auth/auth-context";

function getGreeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function HomeScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const c = scheme === "dark" ? Colors.dark : Colors.light;
  const { localProfile } = useAuth();
  const userName = localProfile?.ownerName?.trim();
  const greeting = getGreeting(new Date().getHours());
  const heading = userName ? `${greeting}, ${userName}.` : `${greeting}.`;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.background }]}>
      <AmbientBackground />
      <ScreenTransition>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.brand, { color: c.text }]}>quoteflow.</Text>
            <Text style={[styles.tagline, { color: c.textSecondary }]}>
              YOUR BUSINESS, IN GOOD ORDER.
            </Text>
          </View>
        </View>

        {/* Greeting */}
        <Reveal style={styles.greeting}>
          <Text style={[styles.eyebrow, { color: c.accent }]}>
            YOUR WORKSPACE
          </Text>

          <Text style={[styles.heading, { color: c.text }]}>{heading}</Text>

          <Text style={[styles.subtitle, { color: c.textSecondary }]}>
            Ready to take care of business?
          </Text>
        </Reveal>

        {/* Feature card */}
        <Reveal index={1}>
        <View dataSet={{ qf: "hero" }} style={styles.balanceCard}>
          <Text style={styles.cardEyebrow}>QUOTE AND INVOICE MANAGEMENT</Text>

          <Text style={styles.cardHeading}>Everything starts</Text>
          <Text style={styles.cardHeading}>with a clear record.</Text>

          <View style={styles.cardFooter}>
            <Text style={styles.cardFooterText}>YOUR BUSINESS DESK</Text>
            <BrandLogo size={36} style={styles.cardMarkLogo} />
          </View>
        </View>

        </Reveal>

        {/* Create new */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>
            Create new
          </Text>

          <Text style={[styles.sectionCaption, { color: c.textSecondary }]}>
            DOCUMENTS
          </Text>
        </View>

        <Reveal index={2} style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create quotation"
            dataSet={{ qf: "lift" }}
            onPress={() =>
              router.navigate({
                pathname: "/documents",
                params: { tab: "quotations" },
              })
            }
            style={({ pressed }) => [
              styles.actionCard,
              {
                backgroundColor: c.backgroundElement,
                borderColor: c.outlineSoft,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <View style={[styles.actionIcon, { borderColor: c.outlineSoft }]}>
              <Text style={[styles.actionSymbol, { color: c.accent }]}>＋</Text>
            </View>

            <Text style={[styles.actionTitle, { color: c.text }]}>
              Quotation
            </Text>

            <Text
              style={[styles.actionDescription, { color: c.textSecondary }]}
            >
              Share an estimate with your client.
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create invoice"
            dataSet={{ qf: "lift" }}
            onPress={() =>
              router.navigate({
                pathname: "/documents",
                params: { tab: "invoices" },
              })
            }
            style={({ pressed }) => [
              styles.actionCard,
              {
                backgroundColor: c.backgroundElement,
                borderColor: c.outlineSoft,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <View style={[styles.actionIcon, { borderColor: c.outlineSoft }]}>
              <Text style={[styles.actionSymbol, { color: c.accent }]}>＋</Text>
            </View>

            <Text style={[styles.actionTitle, { color: c.text }]}>Invoice</Text>

            <Text
              style={[styles.actionDescription, { color: c.textSecondary }]}
            >
              Create a record of work billed.
            </Text>
          </Pressable>
        </Reveal>

        {/* Recent documents */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>
            Recent documents
          </Text>

          <Text style={[styles.sectionCaption, { color: c.textSecondary }]}>
            HISTORY
          </Text>
        </View>

        <View
          style={[
            styles.emptyState,
            {
              borderColor: c.outlineSoft,
              backgroundColor: c.backgroundElement,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIcon,
              { backgroundColor: c.backgroundSelected },
            ]}
          >
            <Text style={[styles.emptyIconText, { color: c.accent }]}>↗</Text>
          </View>

          <Text style={[styles.emptyTitle, { color: c.text }]}>
            A clean slate.
          </Text>

          <Text style={[styles.emptyDescription, { color: c.textSecondary }]}>
            Your quotations and invoices will appear here once you create them.
          </Text>
        </View>

        {/* Footer */}
        <Text style={[styles.footer, { color: c.muted }]}>
          QUOTEFLOW · BUILT FOR BUSINESS
        </Text>
      </ScrollView>
      </ScreenTransition>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },

  content: {
    paddingHorizontal: 28,
    paddingTop: 24,
    paddingBottom: 48,
    maxWidth: 1100,
    width: "100%",
    alignSelf: "center",
  },

  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  brand: {
    fontFamily: Fonts.serif,
    fontWeight: "700",
    fontSize: 27,
    letterSpacing: -1.2,
  },

  tagline: {
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    fontSize: 9,
    letterSpacing: 1.7,
    marginTop: 4,
  },



  greeting: {
    marginTop: 42,
    marginBottom: 28,
  },

  eyebrow: {
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    fontSize: 10,
    letterSpacing: 2,
    marginBottom: 12,
  },

  heading: {
    fontFamily: Fonts.serif,
    fontWeight: "700",
    fontSize: 38,
    letterSpacing: -1.5,
  },

  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginTop: 9,
  },

  balanceCard: {
    backgroundColor: "#004B40",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#1C6558",
    padding: 30,
    minHeight: 220,
    justifyContent: "center",
  },

  cardEyebrow: {
    color: "#C8DCD5",
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    fontSize: 9,
    letterSpacing: 1.8,
    marginBottom: 22,
  },

  cardHeading: {
    color: "#FFFFFF",
    fontFamily: Fonts.rounded,
    fontWeight: "600",
    fontSize: 27,
    letterSpacing: -0.7,
  },

  cardFooter: {
    marginTop: 28,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#39766B",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  cardFooterText: {
    color: "#C8DCD5",
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    fontSize: 9,
    letterSpacing: 1.5,
  },

    cardMarkLogo: {
    width: 36,
    height: 36,
  },

  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginTop: 38,
    marginBottom: 17,
  },

  sectionTitle: {
    fontFamily: Fonts.rounded,
    fontWeight: "600",
    fontSize: 19,
    letterSpacing: -0.4,
  },

  sectionCaption: {
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    fontSize: 9,
    letterSpacing: 1.5,
  },

  actions: {
    flexDirection: "row",
    gap: 14,
  },

  actionCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 165,
    borderWidth: 1,
    borderRadius: 22,
    padding: 20,
    boxShadow: Surfaces.glass.boxShadow,
  },

  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: "#E5F1ED",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 17,
  },

  actionSymbol: {
    fontFamily: Fonts.sans,
    fontSize: 23,
    lineHeight: 28,
  },

  actionTitle: {
    fontFamily: Fonts.rounded,
    fontWeight: "600",
    fontSize: 16,
  },

  actionDescription: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 7,
  },

  emptyState: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 30,
    alignItems: "center",
    boxShadow: Surfaces.glass.boxShadow,
  },

  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 15,
  },

  emptyIconText: {
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    fontSize: 21,
  },

  emptyTitle: {
    fontFamily: Fonts.rounded,
    fontWeight: "600",
    fontSize: 16,
  },

  emptyDescription: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 7,
    maxWidth: 280,
  },

  footer: {
    fontFamily: Fonts.sansMedium,
    fontWeight: "500",
    textAlign: "center",
    fontSize: 9,
    letterSpacing: 1.5,
    marginTop: 38,
  },
});
