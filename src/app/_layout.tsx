import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme, View } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';
import { getAuthRouteState } from '@/features/auth/auth-state';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { isLoading, user, accountStatus } = useAuth();
  const routeState = getAuthRouteState(isLoading, user, accountStatus);

  return (
    <>
      <AnimatedSplashOverlay />
      {routeState === 'loading' ? (
        <View style={{ flex: 1 }} />
      ) : (
        <Stack
          key={user?.uid ?? 'signed-out'}
          screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={routeState === 'auth'}>
            <Stack.Screen name="auth" />
          </Stack.Protected>
          <Stack.Protected guard={routeState === 'bootstrap'}>
            <Stack.Screen name="bootstrap-profile" />
          </Stack.Protected>
          <Stack.Protected guard={routeState === 'app'}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
        </Stack>
      )}
    </>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ThemeProvider>
  );
}
