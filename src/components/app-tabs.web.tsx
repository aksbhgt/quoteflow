import {
  TabList,
  TabListProps,
  Tabs,
  TabSlot,
  TabTrigger,
  TabTriggerSlotProps,
} from "expo-router/ui";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { LayoutChangeEvent, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Colors, MaxContentWidth, Spacing, Surfaces } from "@/constants/theme";
import { useReducedMotion } from "@/components/ui/motion";

import { BrandLogo } from "./brand-logo";
import { ThemedText } from "./themed-text";
import { ThemedView } from "./themed-view";

type TabLayout = { x: number; width: number; height: number };

type TabIndicatorContextValue = {
  registerTab: (name: string, layout: TabLayout) => void;
  setActiveTab: (name: string) => void;
};

const TabIndicatorContext = createContext<TabIndicatorContextValue | null>(null);

export default function AppTabs() {
  return (
    <Tabs style={{ flex: 1, minHeight: 0 }}>
      <TabList asChild>
        <CustomTabList>
          <TabTrigger name="index" href="/" asChild>
            <TabButton name="index">Home</TabButton>
          </TabTrigger>

          <TabTrigger name="documents" href="/documents" asChild>
            <TabButton name="documents">Documents</TabButton>
          </TabTrigger>

          <TabTrigger name="clients" href="/clients" asChild>
            <TabButton name="clients">Clients</TabButton>
          </TabTrigger>

          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton name="settings">Settings</TabButton>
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
  Pick<ComponentProps<typeof Pressable>, "ref"> & {
    name: string;
  };

export function TabButton({ children, isFocused, name, ...props }: TabButtonProps) {
  const indicator = useContext(TabIndicatorContext);

  useEffect(() => {
    if (isFocused && name) indicator?.setActiveTab(name);
  }, [indicator, isFocused, name]);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { x, width, height } = event.nativeEvent.layout;
      indicator?.registerTab(name, { x, width, height });
    },
    [indicator, name]
  );

  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      aria-selected={isFocused}
      onLayout={onLayout}
      style={({ pressed }) => [styles.tabButton, pressed && styles.pressed]}
    >
      <View style={styles.tabButtonView}>
        <ThemedText
          type="small"
          themeColor={isFocused ? "backgroundElement" : "textSecondary"}
          numberOfLines={1}
        >
          {children}
        </ThemedText>
      </View>
    </Pressable>
  );
}

export function CustomTabList(props: TabListProps) {
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [layouts, setLayouts] = useState<Record<string, TabLayout>>({});
  const [activeTab, setActiveTabState] = useState<string | null>(null);

  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);
  const indicatorHeight = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);

  const registerTab = useCallback((name: string, layout: TabLayout) => {
    setLayouts((prev) => {
      const current = prev[name];
      if (
        current &&
        current.x === layout.x &&
        current.width === layout.width &&
        current.height === layout.height
      ) {
        return prev;
      }
      return { ...prev, [name]: layout };
    });
  }, []);

  const setActiveTab = useCallback((name: string) => {
    setActiveTabState((prev) => (prev === name ? prev : name));
  }, []);

  const contextValue = useMemo(
    () => ({ registerTab, setActiveTab }),
    [registerTab, setActiveTab]
  );

  useEffect(() => {
    if (!activeTab) return;
    const layout = layouts[activeTab];
    if (!layout) return;

    const target = { x: layout.x, width: layout.width, height: layout.height };
    if (reducedMotion) {
      indicatorX.value = target.x;
      indicatorWidth.value = target.width;
      indicatorHeight.value = target.height;
      indicatorOpacity.value = 1;
      return;
    }

    // First reveal: position instantly, then animate subsequent moves.
    if (indicatorOpacity.value === 0) {
      indicatorX.value = target.x;
      indicatorWidth.value = target.width;
      indicatorHeight.value = target.height;
      indicatorOpacity.value = withTiming(1, { duration: 180 });
      return;
    }

    const springConfig = { damping: 22, stiffness: 220, mass: 0.9 };
    indicatorX.value = withSpring(target.x, springConfig);
    indicatorWidth.value = withSpring(target.width, springConfig);
    indicatorHeight.value = withSpring(target.height, springConfig);
    indicatorOpacity.value = withTiming(1, { duration: 120 });
  }, [activeTab, indicatorHeight, indicatorOpacity, indicatorWidth, indicatorX, layouts, reducedMotion]);

  // Re-align on resize/layout changes (layouts update triggers effect above).

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    width: indicatorWidth.value,
    height: indicatorHeight.value,
    opacity: indicatorOpacity.value,
  }));

  return (
    <TabIndicatorContext.Provider value={contextValue}>
      <View {...props} style={styles.tabListContainer}>
        <ThemedView
          type="backgroundElement"
          dataSet={{ qf: "glass" }}
          style={[styles.innerContainer, width < 600 && styles.innerNarrow]}
        >
          {width >= 600 && (
            <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(250)} style={styles.brandLockup}>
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

          <View style={[styles.tabsRow, width < 600 && styles.tabsRowNarrow]}>
            <Animated.View
              pointerEvents="none"
              style={[styles.activeIndicator, indicatorStyle]}
            />
            {props.children as ReactNode}
          </View>
        </ThemedView>
      </View>
    </TabIndicatorContext.Provider>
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
    position: "relative",
  },
  tabsRowNarrow: {
    gap: Spacing.one,
  },
  tabButton: {
    flexGrow: 1,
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
  activeIndicator: {
    position: "absolute",
    left: 0,
    top: 0,
    backgroundColor: Colors.light.accent,
    borderRadius: Spacing.four,
  },
});
