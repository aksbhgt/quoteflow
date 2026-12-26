import {
  TabList,
  TabListProps,
  Tabs,
  TabSlot,
  TabTrigger,
  TabTriggerSlotProps,
} from "expo-router/ui";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";

import { MaxContentWidth, Spacing, Surfaces } from "@/constants/theme";

import { BrandLogo } from "./brand-logo";
import { ThemedText } from "./themed-text";
import { ThemedView } from "./themed-view";

export default function AppTabs() {
  return (
    <Tabs style={{ flex: 1, minHeight: 0 }}>
      <TabList asChild>
        <CustomTabList>
          <TabTrigger name="index" href="/" asChild>
            <TabButton>Home</TabButton>
          </TabTrigger>

          <TabTrigger name="documents" href="/documents" asChild>
            <TabButton>Documents</TabButton>
          </TabTrigger>

          <TabTrigger name="clients" href="/clients" asChild>
            <TabButton>Clients</TabButton>
          </TabTrigger>

          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton>Settings</TabButton>
          </TabTrigger>
        </CustomTabList>
      </TabList>

      <TabSlot
        style={{
          flex: 1,
          minHeight: 0,
          overflow: "scroll",
        }}
      />
    </Tabs>
  );
}
type TabButtonProps = Omit<TabTriggerSlotProps, "ref"> &
  Pick<ComponentProps<typeof Pressable>, "ref">;

export function TabButton({ children, isFocused, ...props }: TabButtonProps) {
  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      aria-selected={isFocused}
      style={({ pressed }) => [styles.tabButton, pressed && styles.pressed]}
    >
      <Animated.View layout={LinearTransition.springify().damping(20).stiffness(180)}>
        <ThemedView
          type={isFocused ? "accent" : "backgroundElement"}
          style={[styles.tabButtonView, !isFocused && styles.tabIdle]}
        >
          <ThemedText
            type="small"
            themeColor={isFocused ? "backgroundElement" : "textSecondary"}
            numberOfLines={1}
          >
            {children}
          </ThemedText>
        </ThemedView>
      </Animated.View>
    </Pressable>
  );
}

export function CustomTabList(props: TabListProps) {
  const { width } = useWindowDimensions();

  return (
    <View {...props} style={styles.tabListContainer}>
      <ThemedView
        type="backgroundElement"
        dataSet={{ qf: "glass" }}
        style={[styles.innerContainer, width < 600 && styles.innerNarrow]}
      >
        {width >= 600 && (
          <Animated.View entering={FadeIn.duration(250)} style={styles.brandLockup}>
            <BrandLogo size={24} />
            <ThemedText
              type="smallBold"
              themeColor="accent"
              style={styles.brandText}
            >
              QuoteFlow
            </ThemedText>
          </Animated.View>
        )}

        <Animated.View style={styles.tabsRow} layout={LinearTransition.springify().damping(22).stiffness(170)}>
          {props.children}
        </Animated.View>
      </ThemedView>
    </View>
  );
}

const styles = StyleSheet.create({
  tabListContainer: {
    width: "100%",
    padding: Spacing.two,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
  },
  innerContainer: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.five,
    ...Surfaces.glass,
    flexDirection: "row",
    alignItems: "center",
    flexGrow: 1,
    gap: Spacing.two,
    maxWidth: MaxContentWidth,
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginRight: "auto",
  },
  brandText: {},
  innerNarrow: {
    paddingHorizontal: Spacing.two,
    gap: Spacing.one,
  },
  tabsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    flexGrow: 1,
  },
  tabButton: {
    flexGrow: 1,
  },
  tabIdle: {
    backgroundColor: "transparent",
  },
  pressed: {
    opacity: 0.7,
  },
  tabButtonView: {
    alignItems: "center",
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.four,
  },
});
