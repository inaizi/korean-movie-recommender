// __tests__/userActionFixtures.ts
/// <reference types="node" />

import type { AlertButton, AlertOptions } from 'react-native';
import { loadSubject } from './moduleFixture';

export interface CapturedAlert {
  readonly title: string;
  readonly message?: string;
  readonly buttons: readonly AlertButton[];
  readonly options?: AlertOptions;
}

export function actionFixtures() {
  let alerts: readonly CapturedAlert[] = [];
  const Alert = {
    alert: (title: string, message?: string, buttons: readonly AlertButton[] = [], options?: AlertOptions) => {
      alerts = [...alerts, { title, message, buttons, options }];
    },
  };
  const database = {
    replaceRatings: async () => undefined,
    deleteRating: async () => undefined,
    toggleWatchlist: async () => false,
    setState: async () => undefined,
    ONBOARDING_STATE_KEY: 'onboardingDone', COMPLETED_STATE_VALUE: 'true',
  };
  const { useUserStore } = loadSubject<typeof import('../src/store/userStore')>(
    'src/store/userStore.ts', { './database': database },
  );
  useUserStore.setState({
    ratings: new Map([[1, 4], [2, 5]]), watchlist: new Set([1, 3]), blocked: new Set([4]),
    hydrated: true, onboardingDone: true,
  });
  return {
    useUserStore, Alert, alerts: () => alerts,
    native: {
      Alert, Pressable: 'Pressable', Text: 'Text', View: 'View',
      ActivityIndicator: 'ActivityIndicator', ScrollView: 'ScrollView',
      StyleSheet: { create: (styles: unknown) => styles },
    },
  };
}

export const animationFixture = {
  View: 'AnimatedView', ReduceMotion: { System: 'system' },
  Layout: { duration: () => undefined },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
  withSpring: (value: number) => value,
};

export const iconFixture = Object.fromEntries([
  'ArrowRight', 'Check', 'ChevronRight', 'Heart', 'RotateCcw', 'ScanEye',
  'Star', 'StarHalf', 'Trash2', 'UserRound', 'X',
].map(name => [name, 'Icon']));
