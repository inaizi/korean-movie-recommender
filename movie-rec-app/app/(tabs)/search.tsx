// app/(tabs)/search.tsx

import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from 'expo-router/js-tabs';

import {
  buildSearchIndex, searchMovies, sortSearchMovies,
  useDebouncedQuery, useSearchCatalog, type SearchSort,
} from '../../src/components/SearchCatalog';
import { SearchControls } from '../../src/components/SearchControls';
import { SearchFeedback, SearchResults } from '../../src/components/SearchResults';
import {
  initializeProfileRecommendations, useProfileLambda, useProfileRecommendations,
} from '../../src/components/ProfileRecommendations';
import type { Catalog, Movie } from '../../src/data/types';
import { createEngine } from '../../src/recommender';
import { useUserStore } from '../../src/store/userStore';
import { ko } from '../../src/i18n/ko';
import { theme } from '../../src/theme';

export function createSearchEngine(catalog: Catalog) {
  const searchCatalog = {
    ...catalog, defaults: { ...catalog.defaults, mmrPoolSize: catalog.movies.length },
  };
  return createEngine(searchCatalog);
}

export function useSearchRanking(catalog: Catalog | null, enabled: boolean) {
  const ratings = useUserStore(state => state.ratings);
  const blocked = useUserStore(state => state.blocked);
  const mmrLambda = useProfileLambda();
  const preferencesError = useProfileRecommendations(state => state.error);
  const [rank, setRank] = useState<ReadonlyMap<number, number>>(new Map());
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const engine = useMemo(() => {
    try { return catalog ? createSearchEngine(catalog) : null; }
    catch { return null; }
  }, [catalog, attempt]);
  const retry = useCallback(() => {
    setAttempt(current => current + 1);
    void initializeProfileRecommendations().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!catalog || !enabled) return;
    if (mmrLambda === null) { setReady(false); setError(preferencesError); return; }
    if (!engine) { setError(true); return; }
    let active = true;
    setError(false);
    setReady(false);
    // Search ranks every eligible title; rated or blocked matches remain searchable.
    void Promise.resolve().then(() => engine.recommend({ ratings, blocked }, {
      mmrLambda, limit: catalog.movies.length,
    }))
      .then((results: readonly { readonly movieId: number }[]) => {
        if (active) {
          setRank(new Map(results.map((result, index) => [result.movieId, index])));
          setReady(true);
        }
      }).catch(() => {
        if (active) setError(true);
      });
    return () => { active = false; };
  }, [catalog, engine, enabled, ratings, blocked, attempt, mmrLambda, preferencesError]);

  return { rank, error, retry, ready };
}

export function useSearchFilters(
  catalog: Catalog | null,
  rank: ReadonlyMap<number, number>,
) {
  const [query, setQuery] = useState('');
  const [genres, setGenres] = useState<readonly string[]>([]);
  const [sort, setSort] = useState<SearchSort>('recommended');
  const debouncedQuery = useDebouncedQuery(query);
  const index = useMemo(() => catalog ? buildSearchIndex(catalog) : [], [catalog]);
  const matches = useMemo(() => searchMovies(index, debouncedQuery, genres), [index, debouncedQuery, genres]);
  const movies = useMemo(() => sortSearchMovies(matches, sort, rank), [matches, sort, rank]);
  const toggleGenre = useCallback((genre: string) => {
    setGenres(current => current.includes(genre)
      ? current.filter(value => value !== genre) : [...current, genre]);
  }, []);
  return {
    query,
    genres,
    sort,
    movies,
    setQuery,
    toggleGenre,
    setSort,
  };
}

export function SearchContent({ data, ranking, movies, sort, bottomInset }: {
  readonly data: ReturnType<typeof useSearchCatalog>;
  readonly ranking: ReturnType<typeof useSearchRanking>;
  readonly movies: readonly Movie[];
  readonly sort: SearchSort;
  readonly bottomInset: number;
}) {
  if (!data.ready) {
    return <SearchFeedback error={data.error} loading={!data.error} retry={data.retry} />;
  }
  if (sort === 'recommended' && ranking.error) {
    return <SearchFeedback error retry={ranking.retry} />;
  }
  if (sort === 'recommended' && !ranking.ready) return <SearchFeedback loading />;
  return <SearchResults movies={movies} bottomInset={bottomInset} />;
}

export function SearchScreen() {
  const bottomInset = useBottomTabBarHeight();
  const data = useSearchCatalog();
  const ranking = useSearchRanking(data.catalog, data.ready);
  const filters = useSearchFilters(data.catalog, ranking.rank);
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.content}>
        <Text accessibilityRole="header" style={styles.heading}>{ko.tabs.search}</Text>
        <SearchControls
          query={filters.query}
          onQueryChange={filters.setQuery}
          genres={data.catalog?.labels.genresKo ?? []}
          selectedGenres={filters.genres}
          onGenreToggle={filters.toggleGenre}
          sort={filters.sort}
          onSortChange={filters.setSort}
        />
        <View style={styles.results}>
          <SearchContent
            data={data}
            ranking={ranking}
            movies={filters.movies}
            sort={filters.sort}
            bottomInset={bottomInset}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.background,
  },
  content: {
    flex: theme.spacing.layout.flex,
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignSelf: 'center',
  },
  heading: {
    ...theme.typography.display,
    color: theme.colors.text,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.layout.screenTop,
    paddingBottom: theme.spacing.xl,
  },
  results: {
    flex: theme.spacing.layout.flex,
  },
});

export default SearchScreen;
