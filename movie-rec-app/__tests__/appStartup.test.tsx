// __tests__/appStartup.test.tsx
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, Fragment, type PropsWithChildren } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { create as createStore } from 'zustand';

import { ko } from '../src/i18n/ko';
import { deferred, loadSubject, loadThemeFixture } from './moduleFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const native = {
  View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: (styles: unknown) => styles },
};
const font = { fontFamily: 'system', fontWeight: '400' };
const Container = ({ children }: PropsWithChildren) => createElement(Fragment, null, children);
const router = {
  DefaultTheme: { fonts: { regular: font, medium: font, bold: font, heavy: font } },
  ThemeProvider: Container,
  Stack: Object.assign(({ children }: PropsWithChildren) => createElement(Fragment, null, children), {
    Screen: ({ name }: { name: string }) => createElement('screen', { name }),
    Protected: ({ guard, children }: PropsWithChildren<{ guard: boolean }>) =>
      guard ? createElement(Fragment, null, children) : null,
  }),
};

function setup(hydration: () => Promise<void>, onboardingDone: boolean) {
  const useUserStore = createStore(() => ({
    hydrated: false, onboardingDone: false,
    hydrate: async () => {
      await hydration();
      useUserStore.setState({ hydrated: true, onboardingDone });
    },
  }));
  const dependencies = {
    'react-native': native,
    '../store/userStore': { useUserStore },
    '../theme': loadThemeFixture(),
  };
  const startup = loadSubject<typeof import('../src/components/AppStartup')>(
    'src/components/AppStartup.tsx', dependencies,
  );
  const { RootLayout } = loadSubject<typeof import('../app/_layout')>('app/_layout.tsx', {
    'react-native': native,
    'react-native-gesture-handler': { GestureHandlerRootView: 'RootView' },
    'react-native-safe-area-context': { SafeAreaProvider: Container },
    'expo-router': router,
    'expo-font': { useFonts: () => [true, null] },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'expo-splash-screen': {
      preventAutoHideAsync: async () => true, hideAsync: async () => undefined,
      setOptions: () => undefined,
    },
    '../src/components/AppStartup': startup,
    '../src/store/userStore': { useUserStore },
    '../src/theme': loadThemeFixture(),
  });
  return { RootLayout, useUserStore };
}

function screenNames(rendered: ReactTestRenderer): readonly string[] {
  return rendered.root.findAllByType(router.Stack.Screen).map(screen => screen.props.name as string);
}

test('startup: no app routes mount before SQLite hydration, then new users only get onboarding', async () => {
  const hydration = deferred();
  const { RootLayout } = setup(() => hydration.promise, false);
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<RootLayout />); });
  assert.deepEqual(screenNames(rendered), []);
  await act(async () => { hydration.finish(); });
  assert.deepEqual(screenNames(rendered), ['onboarding']);
  await act(async () => { rendered.unmount(); });
});

test('startup: persisted completion exposes home and movie deep links without resetting user navigation', async () => {
  const { RootLayout } = setup(async () => undefined, true);
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<RootLayout />); });
  assert.deepEqual(new Set(screenNames(rendered)), new Set(['(tabs)', 'movie/[id]', 'onboarding']));
  await act(async () => { rendered.unmount(); });
});

test('startup: failed hydration has Korean feedback and retry recovers without opening home', async () => {
  let attempts = 0;
  const { RootLayout } = setup(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('private database failure');
  }, false);
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<RootLayout />); });
  assert.deepEqual(screenNames(rendered), []);
  assert.ok(JSON.stringify(rendered.toJSON()).includes(ko.common.dataError));
  assert.ok(!JSON.stringify(rendered.toJSON()).includes('private database failure'));
  const retry = rendered.root.findByProps({ accessibilityRole: 'button' });
  await act(async () => { retry.props.onPress(); });
  assert.equal(attempts, 2);
  assert.deepEqual(screenNames(rendered), ['onboarding']);
  await act(async () => { rendered.unmount(); });
});

test('startup: clearing a completed profile immediately revokes app routes', async () => {
  const { RootLayout, useUserStore } = setup(async () => undefined, true);
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<RootLayout />); });
  await act(async () => { useUserStore.setState({ onboardingDone: false }); });
  assert.deepEqual(screenNames(rendered), ['onboarding']);
  await act(async () => { rendered.unmount(); });
});
