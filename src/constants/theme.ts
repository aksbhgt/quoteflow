import '@/global.css';
import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#242522',
    background: '#F7F5F0',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#EFECE4',
    textSecondary: '#77786F',
    accent: '#B85F43',
    border: '#E6E2D9',
    success: '#47745D',
    muted: '#A5A398',
  },
  dark: {
    text: '#F0EEE7',
    background: '#151916',
    backgroundElement: '#202722',
    backgroundSelected: '#29332D',
    textSecondary: '#A6ADA4',
    accent: '#D17B5E',
    border: '#354039',
    success: '#83B496',
    muted: '#747E75',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'system-ui',
    serif: 'Georgia',
    rounded: 'system-ui',
    mono: 'monospace',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
