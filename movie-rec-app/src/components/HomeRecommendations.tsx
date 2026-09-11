// HomeRecommendations.tsx

import { useCallback, useEffect, useMemo, useState } from 'react';

import { getCatalog } from '../data/catalog';
import type { Catalog, Movie } from '../data/types';
import { ko } from '../i18n/ko';
import { createEngine } from '../recommender';
import { useUserStore } from '../store/userStore';
import type { HomeMovieItem } from './HomeCard';
import type { HomeShelf } from './HomeSection';
import { initializeProfileRecommendations, useProfileLambda } from './ProfileRecommendations';

const RECOMMENDATION_COUNT = 20;
const PREFERRED_GENRE_COUNT = 2;

interface HomeCatalogState {
  readonly catalog: Catalog | undefined;
  readonly failed: boolean;
}

async function loadHomeCatalog(): Promise<Catalog> {
  await initializeProfileRecommendations();
  return getCatalog();
}

export function useHomeCatalog() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<HomeCatalogState>({ catalog: undefined, failed: false });
  const retry = useCallback(() => setAttempt(current => current + 1), []);
  useEffect(() => {
    let active = true;
    setState({ catalog: undefined, failed: false });
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void loadHomeCatalog().then(catalog => {
          if (active) setState({ catalog, failed: false });
        }).catch(() => {
          if (active) setState({ catalog: undefined, failed: true });
        });
      });
    });
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [attempt]);
  return { ...state, retry };
}

type HomeEngine = ReturnType<typeof createEngine>;
export type HomeProfile = Parameters<HomeEngine['recommend']>[0];
export type HomeRecommendation = ReturnType<HomeEngine['recommend']>[number];

export interface HomeRecommendations {
  readonly featured: HomeMovieItem | undefined;
  readonly sections: readonly HomeShelf[];
}

export function selectHomeCollaborative(
  candidates: readonly HomeRecommendation[], limit = RECOMMENDATION_COUNT,
): readonly HomeRecommendation[] {
  const unique = [...new Map(candidates.map(item => [item.movieId, item])).values()];
  const byCf = (left: HomeRecommendation, right: HomeRecommendation) =>
    right.components.cf - left.components.cf;
  return [
    ...unique.filter(item => item.dominant === 'cf').sort(byCf),
    ...unique.filter(item => item.dominant !== 'cf').sort(byCf),
  ].slice(0, limit);
}

export function selectHomeGenres(
  catalog: Catalog, engine: HomeEngine, profile: HomeProfile,
): readonly number[] {
  const affinity = new Map(
    engine.genreAffinity(profile).map(item => [item.genre, item.value]),
  );
  return catalog.labels.genresKo.map((genre, genreId) => ({
    genreId, affinity: affinity.get(genre) ?? 0,
    popularity: catalog.movies.reduce((total, movie, index) =>
      movie.genreIds.includes(genreId) && !profile.blocked.has(movie.id)
        ? total + catalog.popularity[index] : total, 0),
  })).sort((left, right) => right.affinity - left.affinity || right.popularity - left.popularity)
    .slice(0, PREFERRED_GENRE_COUNT).map(item => item.genreId);
}

export function selectHomeTrending(catalog: Catalog, profile: HomeProfile): readonly HomeMovieItem[] {
  return catalog.movies.filter(movie => !profile.blocked.has(movie.id))
    .sort((left, right) => catalog.popularity[catalog.indexOf(right.id)]
      - catalog.popularity[catalog.indexOf(left.id)])
    .map(movie => ({ movie, reason: ko.reason.popularity }));
}

function recommendationItems(
  recommendations: readonly HomeRecommendation[], catalog: Catalog, profile: HomeProfile,
): readonly HomeMovieItem[] {
  return recommendations.flatMap(item => {
    const movie: Movie | undefined = catalog.movies[catalog.indexOf(item.movieId)];
    return movie && !profile.blocked.has(movie.id) && !profile.ratings.has(movie.id)
      ? [{ movie, reason: item.reason }] : [];
  });
}

export function buildHomeRecommendations(
  catalog: Catalog, engine: HomeEngine, profile: HomeProfile,
  mmrLambda = catalog.defaults.mmrLambda,
): HomeRecommendations {
  const forYou = recommendationItems(engine.recommend(profile, { mmrLambda }), catalog, profile)
    .slice(0, RECOMMENDATION_COUNT);
  const genreSections = selectHomeGenres(catalog, engine, profile).map(genreId => ({
    id: String(genreId), title: ko.home.genreTitle(catalog.labels.genresKo[genreId]),
    items: recommendationItems(engine.recommend(profile, {
      genreFilter: genreId, mmrLambda,
    }), catalog, profile).slice(0, RECOMMENDATION_COUNT),
  }));
  const candidates = engine.recommend(profile, { limit: catalog.movies.length, mmrLambda });
  const collaborative = recommendationItems(selectHomeCollaborative(candidates), catalog, profile);
  const trending = selectHomeTrending(catalog, profile);
  return {
    featured: forYou[0] ?? trending[0],
    sections: [
      { id: ko.home.forYouTitle, title: ko.home.forYouTitle, items: forYou },
      ...genreSections,
      { id: ko.home.similarTasteTitle, title: ko.home.similarTasteTitle, items: collaborative },
      { id: ko.home.popularTitle, title: ko.home.popularTitle, items: trending },
    ],
  };
}

export function useHomeRecommendations(
  catalog: Catalog | undefined, profileVersion: number, refreshSequence: number,
) {
  const mmrLambda = useProfileLambda();
  const engineState = useMemo(() => {
    if (!catalog) return { engine: undefined, failed: false };
    try {
      const engine: HomeEngine = createEngine(catalog);
      return { engine, failed: false };
    } catch {
      return { engine: undefined, failed: true };
    }
  }, [catalog]);
  return useMemo(() => {
    if (!catalog || !engineState.engine || mmrLambda === null) {
      return { data: undefined, failed: engineState.failed };
    }
    try {
      const snapshot = useUserStore.getState();
      const profile: HomeProfile = {
        ratings: snapshot.ratings, blocked: snapshot.blocked,
      };
      return { data: buildHomeRecommendations(catalog, engineState.engine, profile, mmrLambda), failed: false };
    } catch {
      return { data: undefined, failed: true };
    }
  }, [catalog, engineState, profileVersion, refreshSequence, mmrLambda]);
}
