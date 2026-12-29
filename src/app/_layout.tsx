import { DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StyleSheet, View } from "react-native";

import { AnimatedSplashOverlay } from "@/components/animated-icon";
import { Colors } from "@/constants/theme";
import { AuthProvider, useAuth } from "@/features/auth/auth-context";
import { getAuthRouteState } from "@/features/auth/auth-state";

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { isLoading, user, accountStatus } = useAuth();
  const routeState = getAuthRouteState(isLoading, user, accountStatus);

  // Keep the navigator mounted during auth resolution so browser refresh
  // preserves the current URL. Guards only narrow once the destination is
  // known; while loading, routes remain available and a cover prevents flashes.
  const showAuth = routeState === "loading" || routeState === "auth";
  const showBootstrap = routeState === "loading" || routeState === "bootstrap";
  const showApp = routeState === "loading" || routeState === "app";

  return (
    <>
      <AnimatedSplashOverlay />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={showAuth}>
          <Stack.Screen name="auth" />
        </Stack.Protected>
        <Stack.Protected guard={showBootstrap}>
          <Stack.Screen name="bootstrap-profile" />
        </Stack.Protected>
        <Stack.Protected guard={showApp}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Screen name="privacy" />
      </Stack>
      {routeState === "loading" ? (
        <View style={styles.loadingCover} pointerEvents="none" />
      ) : null}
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
  return (
    <ThemeProvider value={navTheme}>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  loadingCover: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#F1F1F1",
    zIndex: 999,
  },
});
