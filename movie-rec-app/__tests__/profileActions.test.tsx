// __tests__/profileActions.test.tsx
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { create as createStore } from 'zustand';

import { PROFILE_DEMO_RATINGS } from '../src/components/ProfileDemoProfiles';
import { ko } from '../src/i18n/ko';
import { loadSubject, loadThemeFixture } from './moduleFixture';
import { actionFixtures, animationFixture, iconFixture } from './userActionFixtures';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function profileFixture() {
  const fixture = actionFixtures();
  let destinations: readonly string[] = [];
  const components = loadSubject<typeof import('../src/components/ProfileActions')>(
    'src/components/ProfileActions.tsx', {
      'react-native': fixture.native, 'lucide-react-native': iconFixture,
      'react-native-reanimated': animationFixture, '../theme': loadThemeFixture(),
    },
  );
  const useProfileRecommendations = createStore(() => ({
    ready: true, busy: false, error: false, lambda: 0.75, elapsedMs: null,
    catalog: { defaults: { weightTransitionN: 20 } }, engine: {},
  }));
  const screen = loadSubject<typeof import('../app/(tabs)/profile')>('app/(tabs)/profile.tsx', {
    'react-native': fixture.native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router/js-tabs': { useBottomTabBarHeight: () => 0 },
    'expo-router': { useRouter: () => ({ replace: (path: string) => { destinations = [...destinations, path]; } }) },
    'lucide-react-native': iconFixture,
    '../../src/theme': loadThemeFixture(),
    '../../src/store/userStore': { useUserStore: fixture.useUserStore },
    '../../src/components/ProfileActions': components,
    '../../src/components/ProfileDiversitySlider': { ProfileDiversitySlider: () => null },
    '../../src/components/ProfileVisualizations': { ProfileGenreChart: () => null, ProfileSummaryCard: () => null },
    '../../src/components/ProfileWeightsPanel': { ProfileWeightsPanel: () => null },
    '../../src/components/ProfileRecommendations': {
      useProfileRecommendations, initializeProfileRecommendations: async () => undefined,
      recomputeProfileRecommendations: async () => undefined,
      profileInsights: () => ({ weights: {}, genres: [] }),
    },
  });
  return { ...fixture, ...screen, destinations: () => destinations };
}

test('demo profile: cancellation preserves every rating, saved movie, and blocked movie', async () => {
  const fixture = profileFixture();
  const previous = fixture.useUserStore.getState();
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<fixture.ProfileScreen />); });
  const choice = rendered.root.findByProps({ accessibilityLabel: ko.profile.newUser });
  await act(async () => { choice.props.onPress(); });
  assert.deepEqual(fixture.useUserStore.getState().ratings, previous.ratings);
  assert.equal(fixture.alerts().length, 1);
  const dialog = fixture.alerts()[0];
  assert.ok(dialog.message?.includes('모든 평가'));
  assert.ok(dialog.message?.includes('찜한 영화와 관심 없는 영화 설정은 유지'));
  assert.ok(dialog.message?.includes('복구할 수 없어요'));
  await act(async () => { dialog.buttons.find(button => button.style === 'cancel')?.onPress?.(); });
  assert.deepEqual(fixture.useUserStore.getState(), previous);
  assert.deepEqual(fixture.destinations(), []);
  await act(async () => { rendered.unmount(); });
});

test('demo profile: confirming a genre preset replaces only ratings and opens recommendations', async () => {
  const fixture = profileFixture();
  const previous = fixture.useUserStore.getState();
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<fixture.ProfileScreen />); });
  await act(async () => {
    rendered.root.findByProps({ accessibilityLabel: ko.profile.thrillerFan }).props.onPress();
  });
  assert.deepEqual(fixture.useUserStore.getState().ratings, previous.ratings);
  assert.equal(fixture.alerts().length, 1);
  await act(async () => {
    fixture.alerts()[0].buttons.find(button => button.style === 'destructive')?.onPress?.();
  });
  const current = fixture.useUserStore.getState();
  assert.deepEqual(current.ratings, new Map(PROFILE_DEMO_RATINGS.thriller.map(item => [item.movieId, item.rating])));
  assert.deepEqual(current.watchlist, previous.watchlist);
  assert.deepEqual(current.blocked, previous.blocked);
  assert.deepEqual(fixture.destinations(), ['/(tabs)']);
  await act(async () => { rendered.unmount(); });
});

test('demo profile: new-user confirmation explicitly clears ratings while preserving saved and blocked movies', async () => {
  const fixture = profileFixture();
  const previous = fixture.useUserStore.getState();
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<fixture.ProfileScreen />); });
  await act(async () => {
    rendered.root.findByProps({ accessibilityLabel: ko.profile.newUser }).props.onPress();
  });
  assert.equal(fixture.alerts().length, 1);
  assert.ok(fixture.alerts()[0].message?.includes('모든 평가를 지워요'));
  await act(async () => {
    fixture.alerts()[0].buttons.find(button => button.style === 'destructive')?.onPress?.();
  });
  const current = fixture.useUserStore.getState();
  assert.equal(current.ratings.size, 0);
  assert.deepEqual(current.watchlist, previous.watchlist);
  assert.deepEqual(current.blocked, previous.blocked);
  await act(async () => { rendered.unmount(); });
});
