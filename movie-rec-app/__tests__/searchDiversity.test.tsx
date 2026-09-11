// __tests__/searchDiversity.test.tsx
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { create as createStore } from 'zustand';

import { loadCatalog } from '../src/data/catalog';
import { loadSubject, loadThemeFixture } from './moduleFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function setup(lambda: number | null, error = false) {
  const usePreferences = createStore(() => ({ lambda, error }));
  const useUserStore = createStore(() => ({ ratings: new Map<number, number>(), blocked: new Set<number>() }));
  const subject = loadSubject<typeof import('../app/(tabs)/search')>('app/(tabs)/search.tsx', {
    'react-native': { StyleSheet: { create: (value: unknown) => value } },
    'react-native-safe-area-context': {},
    'expo-router/js-tabs': {},
    '../../src/components/SearchCatalog': {},
    '../../src/components/SearchControls': {},
    '../../src/components/SearchResults': {},
    '../../src/theme': loadThemeFixture(),
    '../../src/store/userStore': { useUserStore },
    '../../src/components/ProfileRecommendations': {
      useProfileLambda: () => usePreferences(state => state.lambda),
      useProfileRecommendations: usePreferences,
      initializeProfileRecommendations: async () => { usePreferences.setState({ lambda: 0.5, error: false }); },
    },
  });
  return { ...subject, usePreferences, useUserStore };
}

test('search diversity: saved lambda changes recommended order without changing ratings', async () => {
  const catalog = await loadCatalog();
  const { useSearchRanking, usePreferences } = setup(1);
  let ranking: ReturnType<typeof useSearchRanking> | undefined;
  function Probe() { ranking = useSearchRanking(catalog, true); return null; }
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<Probe />); });
  assert.ok(ranking?.ready);
  const previous = Array.from(ranking.rank.keys());
  await act(async () => { usePreferences.setState({ lambda: 0.5 }); });
  assert.notDeepEqual(Array.from(ranking.rank.keys()), previous);
  assert.ok(ranking.rank.size > catalog.defaults.topN);
  await act(async () => { rendered.unmount(); });
});

test('search ranking: every eligible match gets a personalized rank beyond the 200-item pool', async () => {
  const catalog = await loadCatalog();
  const { useSearchRanking, useUserStore } = setup(0.75);
  const ratedIds = catalog.movies.slice(0, 50).map(movie => movie.id);
  const blockedIds = catalog.movies.slice(50, 60).map(movie => movie.id);
  useUserStore.setState({
    ratings: new Map(ratedIds.map(id => [id, 4])), blocked: new Set(blockedIds),
  });
  let ranking: ReturnType<typeof useSearchRanking> | undefined;
  function Probe() { ranking = useSearchRanking(catalog, true); return null; }
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<Probe />); });
  assert.equal(ranking?.rank.size, catalog.movies.length - ratedIds.length - blockedIds.length);
  assert.ok(catalog.movies.slice(60).every(movie => ranking?.rank.has(movie.id)));
  await act(async () => { rendered.unmount(); });
});

test('search diversity: settings failure offers a retry and never silently substitutes defaults', async () => {
  const catalog = await loadCatalog();
  const { useSearchRanking } = setup(null, true);
  let ranking: ReturnType<typeof useSearchRanking> | undefined;
  function Probe() { ranking = useSearchRanking(catalog, true); return null; }
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<Probe />); });
  assert.equal(ranking?.error, true);
  assert.equal(ranking?.ready, false);
  await act(async () => { ranking?.retry(); });
  assert.equal(ranking?.error, false);
  assert.equal(ranking?.ready, true);
  assert.ok(ranking?.rank.size);
  await act(async () => { rendered.unmount(); });
});
