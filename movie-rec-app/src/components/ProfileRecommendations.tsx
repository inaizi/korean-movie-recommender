// src/components/ProfileRecommendations.tsx

import { useEffect } from 'react';
import { create } from 'zustand';

import { getCatalog, loadCatalog } from '../data/catalog';
import type { Catalog } from '../data/types';
import { ko } from '../i18n/ko';
import { createEngine } from '../recommender';
import * as database from '../store/database';
import { useUserStore, type UserState } from '../store/userStore';
import { parseProfileLambda } from './ProfileDiversitySlider';
import type { ProfileGenreValue } from './ProfileVisualizations';
import { profileWeightPercentages, type ProfileAlgorithmWeights } from './ProfileWeightsPanel';

type ProfileEngine = ReturnType<typeof createEngine>;
export type ProfileRecommendationResult = Awaited<ReturnType<ProfileEngine['recommend']>>;
export const PROFILE_LAMBDA_STATE_KEY = 'mmrLambda';

interface ProfileRecommendationState {
  readonly catalog: Catalog | null;
  readonly engine: ProfileEngine | null;
  readonly lambda: number | null;
  readonly recommendations: ProfileRecommendationResult | null;
  readonly elapsedMs: number | null;
  readonly busy: boolean;
  readonly ready: boolean;
  readonly error: boolean;
}

export const useProfileRecommendations = create<ProfileRecommendationState>()(() => ({
  catalog: null,
  engine: null,
  lambda: null,
  recommendations: null,
  elapsedMs: null,
  busy: false,
  ready: false,
  error: false,
}));

export function useProfileLambda(): number | null {
  const lambda = useProfileRecommendations(state => state.lambda);
  useEffect(() => {
    void initializeProfileRecommendations().catch(() => undefined);
  }, []);
  return lambda;
}

let initialization: Promise<void> | undefined;
let calculationVersion = 0;

export function profileEngineInput(state: UserState) {
  return {
    ratings: state.ratings,
    blocked: state.blocked,
  };
}

async function restoreProfileRecommendations(): Promise<void> {
  useProfileRecommendations.setState({ busy: true, error: false });
  try {
    await Promise.all([loadCatalog(), useUserStore.getState().hydrate()]);
    const catalog = getCatalog();
    const stored = await database.getState(PROFILE_LAMBDA_STATE_KEY);
    const lambda = parseProfileLambda(stored === null ? catalog.defaults.mmrLambda : Number(stored));
    useProfileRecommendations.setState({
      catalog, engine: createEngine(catalog), lambda, ready: true,
    });
    await recomputeProfileRecommendations();
  } catch (error) {
    useProfileRecommendations.setState({ busy: false, error: true });
    throw error;
  }
}

export async function initializeProfileRecommendations(): Promise<void> {
  if (useProfileRecommendations.getState().ready) return;
  if (!initialization) initialization = restoreProfileRecommendations();
  try {
    await initialization;
  } finally {
    initialization = undefined;
  }
}

export async function recomputeProfileRecommendations(): Promise<void> {
  const version = ++calculationVersion;
  useProfileRecommendations.setState({ busy: true, error: false });
  try {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (version !== calculationVersion) return;
    const { catalog, engine, lambda } = useProfileRecommendations.getState();
    if (!catalog || !engine || lambda === null) throw new Error(ko.common.dataError);
    const profile = profileEngineInput(useUserStore.getState());
    const startedAt = performance.now();
    const recommendations = await engine.recommend(profile, { mmrLambda: lambda });
    const elapsedMs = performance.now() - startedAt;
    if (version !== calculationVersion) return;
    useProfileRecommendations.setState({ recommendations, elapsedMs, busy: false });
  } catch (error) {
    if (version === calculationVersion) {
      useProfileRecommendations.setState({ busy: false, error: true });
    }
    throw error;
  }
}

export async function commitProfileLambda(value: number): Promise<void> {
  const lambda = parseProfileLambda(value);
  if (useProfileRecommendations.getState().lambda === lambda) return;
  await database.setState(PROFILE_LAMBDA_STATE_KEY, String(lambda));
  useProfileRecommendations.setState({ lambda });
  useUserStore.setState(state => ({ profileVersion: state.profileVersion + 1 }));
  await recomputeProfileRecommendations();
}

function clearProfileRecommendations(): void {
  calculationVersion += 1;
  const { catalog } = useProfileRecommendations.getState();
  useProfileRecommendations.setState({
    lambda: catalog ? parseProfileLambda(catalog.defaults.mmrLambda) : null,
    recommendations: null, elapsedMs: null, busy: false, error: false,
  });
}

export async function resetProfileRecommendations(): Promise<void> {
  await useUserStore.getState().reset();
  clearProfileRecommendations();
}

useUserStore.subscribe((current, previous) => {
  if (!useProfileRecommendations.getState().ready) return;
  if (previous.onboardingDone && !current.onboardingDone) {
    clearProfileRecommendations();
    return;
  }
  if (current.ratings !== previous.ratings || current.blocked !== previous.blocked
    || current.watchlist !== previous.watchlist) {
    void recomputeProfileRecommendations().catch(() => undefined);
  }
});

export function profileInsights(engine: ProfileEngine, state: UserState): {
  readonly weights: ProfileAlgorithmWeights;
  readonly genres: readonly ProfileGenreValue[];
} {
  const weights: ProfileAlgorithmWeights = engine.weightsFor(state.ratings.size);
  profileWeightPercentages(weights);
  return {
    weights,
    genres: engine.genreAffinity(profileEngineInput(state)),
  };
}
