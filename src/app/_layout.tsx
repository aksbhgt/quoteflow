import { useFonts } from "expo-font";
import { DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { View } from "react-native";

import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from "@expo-google-fonts/plus-jakarta-sans";

import {
  JetBrainsMono_500Medium,
  JetBrainsMono_700Bold,
} from "@expo-google-fonts/jetbrains-mono";

import { AnimatedSplashOverlay } from "@/components/animated-icon";
import { Colors } from "@/constants/theme";
import { AuthProvider, useAuth } from "@/features/auth/auth-context";
import { getAuthRouteState } from "@/features/auth/auth-state";

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { isLoading, user, accountStatus } = useAuth();
  const routeState = getAuthRouteState(isLoading, user, accountStatus);

  return (
    <>
      <AnimatedSplashOverlay />
      {routeState === "loading" ? (
        <View style={{ flex: 1 }} />
      ) : (
        <Stack
          key={user?.uid ?? "signed-out"}
          screenOptions={{ headerShown: false }}
        >
          <Stack.Protected guard={routeState === "auth"}>
            <Stack.Screen name="auth" />
          </Stack.Protected>
          <Stack.Protected guard={routeState === "bootstrap"}>
            <Stack.Screen name="bootstrap-profile" />
          </Stack.Protected>
          <Stack.Protected guard={routeState === "app"}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
          <Stack.Screen name="privacy" />
        </Stack>
      )}
    </>
  );
}

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Colors.light.accent,
    background: Colors.light.background,
    card: Colors.light.backgroundElement,
    text: Colors.light.text,
    border: Colors.light.border,
  },
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });

  if (!fontsLoaded && !fontError) return null;

  return (
    <ThemeProvider value={navTheme}>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ThemeProvider>
  );
}
