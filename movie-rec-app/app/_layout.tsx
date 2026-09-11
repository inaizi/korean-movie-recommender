// app/_layout.tsx

import { useCallback } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { AppStartupFeedback, useAppStartup } from '../src/components/AppStartup';
import { useUserStore } from '../src/store/userStore';
import { FONT_ASSETS, theme } from '../src/theme';

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

const splashLock = SplashScreen.preventAutoHideAsync().catch(() => false);

SplashScreen.setOptions({
  duration: theme.motion.duration.normal,
  fade: true,
});

const navigationTheme = {
  ...DefaultTheme,
  dark: false,
  colors: {
    primary: theme.colors.primary,
    background: theme.colors.background,
    card: theme.colors.surface,
    text: theme.colors.text,
    border: theme.colors.border,
    notification: theme.colors.accent,
  },
  fonts: {
    regular: {
      fontFamily:
        theme.typography.body.fontFamily ?? DefaultTheme.fonts.regular.fontFamily,
      fontWeight: theme.typography.weight.regular,
    },
    medium: {
      fontFamily:
        theme.typography.label.fontFamily ?? DefaultTheme.fonts.medium.fontFamily,
      fontWeight: theme.typography.weight.semibold,
    },
    bold: {
      fontFamily:
        theme.typography.title.fontFamily ?? DefaultTheme.fonts.bold.fontFamily,
      fontWeight: theme.typography.weight.bold,
    },
    heavy: {
      fontFamily:
        theme.typography.display.fontFamily ?? DefaultTheme.fonts.heavy.fontFamily,
      fontWeight: theme.typography.weight.bold,
    },
  },
} as const;

export function RootStack() {
  const onboardingDone = useUserStore(state => state.onboardingDone);
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: styles.screen,
        headerStyle: styles.screen,
        headerTintColor: theme.colors.primary,
        headerTitleStyle: theme.typography.subtitle,
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Protected guard={onboardingDone}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="movie/[id]"
          options={{ headerShown: true, title: '' }}
        />
      </Stack.Protected>
      <Stack.Screen
        name="onboarding"
        options={{ headerShown: true, title: '' }}
      />
    </Stack>
  );
}

export function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const startup = useAppStartup();
  const ready = fontsLoaded || fontError !== null;

  const handleLayout = useCallback(() => {
    if (ready) {
      void splashLock
        .then(() => SplashScreen.hideAsync())
        .catch(() => undefined);
    }
  }, [ready]);

  if (!ready) {
    return null;
  }

  return (
    <GestureHandlerRootView style={styles.root} onLayout={handleLayout}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ThemeProvider value={navigationTheme}>
          <StatusBar style="dark" />
          {startup.hydrated ? <RootStack /> : (
            <AppStartupFeedback failed={startup.failed} onRetry={startup.retry} />
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.background,
  },
  screen: {
    backgroundColor: theme.colors.background,
  },
});

export default RootLayout;
