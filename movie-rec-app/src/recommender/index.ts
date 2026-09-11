// src/recommender/index.ts

import type { Catalog } from '../data/types';
import { createMmrWorkspace, mmrRerank, selectCandidates } from './diversify';
import { explainRecommendation, preferredGenre } from './explain';
import { collectRatings, contentProfile, genreAffinities } from './profile';
import { collaborativeScores, contentScores, minMax, svdScores } from './scorers';
import type { Engine, RatedInputs, Recommendation, RecommendOptions, UserProfile } from './types';
import { blendScores, dynamicWeights } from './weights';

export type {
  Engine, GenreAffinity, Recommendation, RecommendOptions, ScorerName, UserProfile, Weights,
} from './types';

/** 推荐入口的数值参数约束；类型 ID 和条数均为非负整数。 */
const OPTION_SCHEMAS = {
  limit: { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true },
  mmrLambda: { min: 0, max: 1, integer: false },
  genreFilter: { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true },
} as const;

type NumericOption = keyof typeof OPTION_SCHEMAS;

function validateOption(value: number, name: NumericOption): number {
  const schema = OPTION_SCHEMAS[name];
  if (!Number.isFinite(value) || value < schema.min || value > schema.max
    || (schema.integer && !Number.isInteger(value))) {
    throw new RangeError(`${name}: expected ${schema.integer ? 'integer' : 'number'} in [${schema.min}, ${schema.max}]`);
  }
  return value;
}

function resolveOptions(catalog: Catalog, options: RecommendOptions) {
  const limit = validateOption(options.limit ?? catalog.defaults.topN, 'limit');
  const mmrLambda = validateOption(options.mmrLambda ?? catalog.defaults.mmrLambda, 'mmrLambda');
  if (options.genreFilter !== undefined) validateOption(options.genreFilter, 'genreFilter');
  return { ...options, limit, mmrLambda };
}

function poolSizeFor(catalog: Catalog): number {
  const poolSize = catalog.defaults.mmrPoolSize;
  if (!Number.isSafeInteger(poolSize) || poolSize <= 0) {
    throw new RangeError('mmrPoolSize: expected a positive safe integer');
  }
  return Math.min(poolSize, catalog.itemIds.length);
}

function createWorkspace(catalog: Catalog, poolSize: number) {
  const count = catalog.itemIds.length;
  return {
    ratedIndices: new Float32Array(count),
    ratedValues: new Float32Array(count),
    components: {
      cf: new Float32Array(count), svd: new Float32Array(count),
      content: new Float32Array(count), popularity: minMax(catalog.popularity),
    },
    factors: new Float32Array(catalog.nFactors),
    profile: new Float32Array(catalog.contentDims),
    scores: new Float32Array(count),
    candidates: new Float32Array(count),
    mmr: createMmrWorkspace(poolSize),
  };
}

type Workspace = ReturnType<typeof createWorkspace>;

function scoreComponents(catalog: Catalog, rated: RatedInputs, work: Workspace): void {
  const { indices, values } = rated;
  const { cf, svd, content } = work.components;
  collaborativeScores(catalog, indices, values, cf);
  svdScores(catalog, indices, values, svd, work.factors);
  contentScores(catalog, indices, values, content, work.profile);
  minMax(cf, cf);
  minMax(svd, svd);
  minMax(content, content);
}

function recommend(
  catalog: Catalog, profile: UserProfile, options: RecommendOptions,
  poolSize: number, work: Workspace,
): Recommendation[] {
  const settings = resolveOptions(catalog, options);
  const rated = collectRatings(catalog, profile, work.ratedIndices, work.ratedValues);
  if (settings.limit === 0) return [];
  const weights = dynamicWeights(profile.ratings.size, catalog.defaults.weightTransitionN);
  scoreComponents(catalog, rated, work);
  blendScores(work.components, weights, work.scores);
  const candidates = selectCandidates(catalog, work.scores, profile, settings, poolSize, work.candidates);
  const selected = mmrRerank(catalog, work.scores, candidates, settings.mmrLambda, settings.limit, work.mmr);
  const genre = preferredGenre(catalog, work.profile);
  return Array.from(selected, row => explainRecommendation(
    catalog, row, work.scores[row], work.components, weights, rated, genre, profile.ratings.size === 0,
  ));
}

function similarTo(catalog: Catalog, movieId: number, limit: number): number[] {
  validateOption(limit, 'limit');
  const row = catalog.indexOf(movieId);
  if (row < 0 || limit === 0) return [];
  const result: number[] = [];
  const start = row * catalog.topK;
  for (let offset = start; offset < start + catalog.topK && result.length < limit; offset += 1) {
    const neighborId = catalog.neighborIds[offset];
    if (neighborId < 0 || catalog.indexOf(neighborId) < 0) continue;
    result.push(neighborId);
  }
  return result;
}

/**
 * 创建端上同步混合推荐引擎，所有数值工作区在此分配一次。
 * @param catalog 已加载并校验的共享只读目录，生命周期内数值保持不变。
 * @returns 实现评分、MMR、相似电影查询、类型偏好和动态权重的引擎。
 * 初始化时间/空间 O(M + F + D + P)；每次推荐复用独占 Float32 缓冲区。
 * 打分器不修改 Catalog/UserProfile，结果不持有工作区引用。
 * 方法参数、公式及调用复杂度见 Engine；缓冲区只用于同步计算。
 */
export function createEngine(catalog: Catalog): Engine {
  const poolSize = poolSizeFor(catalog);
  const work = createWorkspace(catalog, poolSize);
  return {
    recommend: (profile, options = {}) => recommend(catalog, profile, options, poolSize, work),
    similarTo: (movieId, limit) => similarTo(catalog, movieId, limit),
    genreAffinity: profile => {
      const rated = collectRatings(catalog, profile, work.ratedIndices, work.ratedValues);
      contentProfile(catalog, rated.indices, rated.values, work.profile);
      return genreAffinities(catalog, work.profile);
    },
    weightsFor: count => dynamicWeights(count, catalog.defaults.weightTransitionN),
  };
}
