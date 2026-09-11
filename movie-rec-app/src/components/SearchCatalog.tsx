// src/components/SearchCatalog.tsx

import { useCallback, useEffect, useState } from 'react';

import { getCatalog, isCatalogLoaded, loadCatalog } from '../data/catalog';
import type { Catalog, Movie } from '../data/types';
import { useUserStore } from '../store/userStore';
import { theme } from '../theme';

const INITIALS = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
] as const;
const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const SYLLABLES_PER_INITIAL = 588;
const SEARCH_DEBOUNCE_MS = theme.motion.duration.fast / 2;

export type SearchSort = 'recommended' | 'rating' | 'recent';

interface SearchEntry {
  readonly movie: Movie;
  readonly title: string;
  readonly originalTitle: string;
  readonly initials: string;
}

interface SearchIndexCache {
  readonly catalog: Catalog;
  readonly entries: readonly SearchEntry[];
}

interface SearchCatalogState {
  readonly catalog: Catalog | null;
  readonly error: boolean;
  readonly retry: () => void;
  readonly ready: boolean;
}

let indexCache: SearchIndexCache | undefined;

function normalizeQuery(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/\s+/gu, '');
}

export function extractInitials(title: string): string {
  return Array.from(title.normalize('NFC'), character => {
    const code = character.charCodeAt(0);
    if (code < HANGUL_START || code > HANGUL_END) return character;
    return INITIALS[Math.floor((code - HANGUL_START) / SYLLABLES_PER_INITIAL)];
  }).join('');
}

export function buildSearchIndex(catalog: Catalog): readonly SearchEntry[] {
  if (indexCache?.catalog === catalog) {
    return indexCache.entries;
  }
  const entries = catalog.movies.map(movie => ({
    movie,
    title: normalizeQuery(movie.title),
    originalTitle: normalizeQuery(movie.originalTitle),
    initials: normalizeQuery(extractInitials(movie.title)),
  }));
  indexCache = { catalog, entries };
  return entries;
}

export function searchMovies(
  index: readonly SearchEntry[],
  query: string,
  genres: readonly string[],
): readonly Movie[] {
  const normalized = normalizeQuery(query);
  return index.filter(entry => {
    const matchesTitle = entry.title.includes(normalized)
      || entry.originalTitle.includes(normalized)
      || entry.initials.includes(normalized);
    const matchesGenres = genres.length === 0
      || genres.some(genre => entry.movie.genres.includes(genre));
    return matchesTitle && matchesGenres;
  }).map(entry => entry.movie);
}

export function sortSearchMovies(
  movies: readonly Movie[],
  sort: SearchSort,
  rank: ReadonlyMap<number, number>,
): readonly Movie[] {
  return [...movies].sort((left, right) => {
    if (sort === 'recent') {
      return (right.year ?? 0) - (left.year ?? 0)
        || right.rating - left.rating || left.id - right.id;
    }
    if (sort === 'rating') {
      return right.rating - left.rating
        || right.ratingCount - left.ratingCount || left.id - right.id;
    }
    return (rank.get(left.id) ?? Number.MAX_SAFE_INTEGER)
      - (rank.get(right.id) ?? Number.MAX_SAFE_INTEGER)
      || right.rating - left.rating || left.id - right.id;
  });
}

export function useDebouncedQuery(query: string): string {
  const [debounced, setDebounced] = useState(query);
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [query]);
  return debounced;
}

export function useSearchCatalog(): SearchCatalogState {
  const [catalog, setCatalog] = useState<Catalog | null>(() => (
    isCatalogLoaded() ? getCatalog() : null
  ));
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hydrated = useUserStore(state => state.hydrated);
  const retry = useCallback(() => {
    setError(false);
    setAttempt(previous => previous + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadCatalog(),
      useUserStore.getState().hydrate(),
    ])
      .then(() => {
        if (active) setCatalog(getCatalog());
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  return {
    catalog,
    error,
    retry,
    ready: catalog !== null && hydrated && !error,
  };
}
