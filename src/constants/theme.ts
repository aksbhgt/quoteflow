import "@/global.css";
import { Platform } from "react-native";

const light = {
  text: "#101828",
  background: "#F1F1F1",
  backgroundElement: "#FFFFFF",
  backgroundSelected: "#E5F1ED",
  textSecondary: "#7B8188",
  accent: "#004B40",
  border: "#D7E7DA",
  borderStrong: "#247c2f",
  outline: "#247c2f",
  outlineSoft: "#B9D8C0",
  success: "#16803C",
  successSoft: "#EAF5EE",
  highlight: "#269B76",
  muted: "#92989D",
  placeholder: "#A1A2B2",
  money: "#247c2f",
} as const;

export const Colors = { light, dark: light } as const;
export type ThemeColor = keyof typeof light;

export const Fonts = {
  sans: "PlusJakartaSans_400Regular",
  sansMedium: "PlusJakartaSans_500Medium",
  serif: "PlusJakartaSans_700Bold",
  rounded: "PlusJakartaSans_600SemiBold",
  mono: "JetBrainsMono_500Medium",
  monoBold: "JetBrainsMono_700Bold",
};

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
