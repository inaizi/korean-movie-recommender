// __tests__/homeDiversity.test.tsx
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { create as createStore } from 'zustand';

import { loadCatalog } from '../src/data/catalog';
import { createEngine, type RecommendOptions, type UserProfile } from '../src/recommender';
import { loadSubject, loadThemeFixture } from './moduleFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const profile: UserProfile = { ratings: new Map(), blocked: new Set() };

test('home compatibility: recommendations work without Array.toSorted and preserve catalog order', async () => {
  const catalog = await loadCatalog();
  const previousIds = catalog.movies.map(movie => movie.id);
  const { buildHomeRecommendations } = setup(0.75);
  const descriptor = Object.getOwnPropertyDescriptor(Array.prototype, 'toSorted');
  Object.defineProperty(Array.prototype, 'toSorted', { configurable: true, value: undefined });
  try {
    const result = buildHomeRecommendations(catalog, createEngine(catalog), profile);
    assert.ok(result.featured);
    assert.ok(result.sections.every(section => section.items.length > 0));
    assert.deepEqual(catalog.movies.map(movie => movie.id), previousIds);
  } finally {
    if (descriptor) Object.defineProperty(Array.prototype, 'toSorted', descriptor);
  }
});

function setup(lambda: number | null) {
  const usePreferences = createStore(() => ({ lambda }));
  const subject = loadSubject<typeof import('../src/components/HomeRecommendations')>(
    'src/components/HomeRecommendations.tsx', {
      '../store/userStore': { useUserStore: { getState: () => profile } },
      './ProfileRecommendations': {
        useProfileLambda: () => usePreferences(state => state.lambda),
        initializeProfileRecommendations: async () => undefined,
      },
    },
  );
  return { ...subject, usePreferences };
}

test('home diversity: all personalized shelves receive the saved MMR lambda', async () => {
  const catalog = await loadCatalog();
  const engine = createEngine(catalog);
  const { buildHomeRecommendations } = setup(0.5);
  const calls: (RecommendOptions | undefined)[] = [];
  const trackedEngine = {
    ...engine,
    recommend: (input: UserProfile, options?: RecommendOptions) => {
      calls.push(options);
      return engine.recommend(input, options);
    },
  };
  const diverse = buildHomeRecommendations(catalog, trackedEngine, profile, 0.5);
  assert.ok(calls.length >= 4);
  assert.ok(calls.every(options => options?.mmrLambda === 0.5));
  const accurate = buildHomeRecommendations(catalog, engine, profile, 1);
  const ids = (items: typeof diverse.sections[number]['items']) => items.map(item => item.movie.id);
  assert.notDeepEqual(ids(diverse.sections[0].items), ids(accurate.sections[0].items));
});

test('home diversity: changing only persisted lambda updates mounted recommendations', async () => {
  const catalog = await loadCatalog();
  const { useHomeRecommendations, usePreferences } = setup(1);
  let result: ReturnType<typeof useHomeRecommendations> | undefined;
  function HomeProbe() {
    result = useHomeRecommendations(catalog, 0, 0);
    return null;
  }
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<HomeProbe />); });
  const previous = result?.data?.sections[0].items.map(item => item.movie.id);
  assert.ok(previous?.length);
  await act(async () => { usePreferences.setState({ lambda: 0.5 }); });
  const current = result?.data?.sections[0].items.map(item => item.movie.id);
  assert.notDeepEqual(current, previous);
  await act(async () => { rendered.unmount(); });
});

test('home diversity: no default recommendations flash while saved lambda is still loading', async () => {
  const catalog = await loadCatalog();
  const { useHomeRecommendations, usePreferences } = setup(null);
  let result: ReturnType<typeof useHomeRecommendations> | undefined;
  function HomeProbe() {
    result = useHomeRecommendations(catalog, 0, 0);
    return null;
  }
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<HomeProbe />); });
  assert.equal(Boolean(result?.data), false);
  await act(async () => { usePreferences.setState({ lambda: 0.5 }); });
  assert.ok(result?.data?.sections[0].items.length);
  await act(async () => { rendered.unmount(); });
});

function persistedPreferences() {
  let saved = '0.5';
  const useUserStore = createStore(() => ({
    ...profile, watchlist: new Set<number>(), profileVersion: 0,
    onboardingDone: true, hydrated: true, hydrate: async () => undefined,
  }));
  const slider = loadSubject<typeof import('../src/components/ProfileDiversitySlider')>(
    'src/components/ProfileDiversitySlider.tsx', {
      'react-native': { StyleSheet: { create: (styles: unknown) => styles } },
      'expo-haptics': {}, 'react-native-reanimated': { ReduceMotion: { System: 'system' } },
      '../theme': loadThemeFixture(),
    },
  );
  const loadPreferences = () => loadSubject<typeof import('../src/components/ProfileRecommendations')>(
    'src/components/ProfileRecommendations.tsx', {
      '../store/userStore': { useUserStore },
      '../store/database': {
        getState: async (key: string) => { assert.equal(key, 'mmrLambda'); return saved; },
        setState: async (key: string, value: string) => { assert.equal(key, 'mmrLambda'); saved = value; },
      },
      './ProfileDiversitySlider': slider,
      './ProfileWeightsPanel': {},
    },
    { requestAnimationFrame: (callback: () => void) => { callback(); return 1; } },
  );
  return { useUserStore, loadPreferences, saved: () => saved };
}

test('home diversity integration: restore SQLite setting, update profile control, then restore it again', async () => {
  const catalog = await loadCatalog();
  const storage = persistedPreferences();
  const preferences = storage.loadPreferences();
  const { useHomeRecommendations } = loadSubject<typeof import('../src/components/HomeRecommendations')>(
    'src/components/HomeRecommendations.tsx', {
      '../store/userStore': { useUserStore: storage.useUserStore },
      './ProfileRecommendations': preferences,
    },
  );
  let result: ReturnType<typeof useHomeRecommendations> | undefined;
  function HomeProbe() { result = useHomeRecommendations(catalog, 0, 0); return null; }
  let rendered!: ReactTestRenderer;
  await act(async () => {
    rendered = create(<HomeProbe />);
    await preferences.initializeProfileRecommendations();
  });
  const currentIds = () => result?.data?.sections[0].items.map(item => item.movie.id);
  const expectedIds = (lambda: number) => createEngine(catalog)
    .recommend(profile, { mmrLambda: lambda }).map(item => item.movieId);
  assert.deepEqual(currentIds(), expectedIds(0.5));
  await act(async () => { await preferences.commitProfileLambda(1); });
  assert.equal(storage.saved(), '1');
  assert.deepEqual(currentIds(), expectedIds(1));
  const restarted = storage.loadPreferences();
  await restarted.initializeProfileRecommendations();
  assert.equal(restarted.useProfileRecommendations.getState().lambda, 1);
  await act(async () => { rendered.unmount(); });
});
