// __tests__/recommender.test.ts
/// <reference types="node" />

import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { loadCatalog } from '../src/data/catalog';
import type { Catalog, Movie } from '../src/data/types';
import { ko } from '../src/i18n/ko';
import { createEngine } from '../src/recommender';
import type { UserProfile } from '../src/recommender';
import { collaborativeScores, contentScores, minMax, svdScores } from '../src/recommender/scorers';

const TOLERANCE = 1e-6;
const PERFORMANCE_LIMIT_MS = 30;
const PERFORMANCE_RUNS = 20;
const HISTORY_SIZE = 50;
const EMPTY: UserProfile = { ratings: new Map(), blocked: new Set() };

function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < TOLERANCE, `${actual} ≈ ${expected}`);
}

function movie(id: number, genreId: number): Movie {
  return {
    id, title: `영화 ${id}`, originalTitle: `Movie ${id}`, year: 2000,
    runtime: 100, genres: [genreId === 0 ? '액션' : '로맨스'], genreIds: [genreId],
    overview: '', directors: [], cast: [], rating: 4, ratingCount: 100,
    blurhash: '', posterWidth: 100, posterHeight: 150,
  };
}

function fixture(overrides: Partial<Catalog> = {}): Catalog {
  const itemIds = Int32Array.of(10, 20, 30, 40, 50, 60, 70, 80);
  return {
    movies: Array.from(itemIds, (id, i) => movie(id, i < 5 ? 0 : 1)), itemIds,
    indexOf: id => itemIds.indexOf(id), topK: 3,
    neighborIds: Int32Array.of(
      40, 50, -1, 40, -1, -1, 40, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
    ),
    neighborSims: Float32Array.of(
      0.5, 0.5, 0, 0.75, 0, 0, 0.5, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ),
    nFactors: 2, itemFactors: new Float32Array(16), itemBias: new Float32Array(8),
    globalMean: 3, contentDims: 2,
    contentVectors: Float32Array.of(1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1),
    blocks: { genre: { start: 0, stop: 2 } },
    popularity: Float32Array.of(1, 0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0),
    labels: { genresEn: ['Action', 'Romance'], genresKo: ['액션', '로맨스'], decades: [], people: [] },
    defaults: { weightTransitionN: 20, mmrLambda: 0.75, mmrPoolSize: 200, topN: 3,
      implicitThreshold: 4, cfNeutralRating: 3.5 },
    attribution: '', loadDurationMs: 0, ...overrides,
  };
}

test('weights: cold start, transition, and monotonically increasing content', () => {
  const engine = createEngine(fixture());
  const cold = engine.weightsFor(0);
  assert.equal(cold.cf, 0);
  assert.equal(cold.svd, 0);
  close(cold.content, 1 / 14);
  close(cold.popularity, 13 / 14);
  close(Object.values(cold).reduce((sum, value) => sum + value, 0), 1);
  assert.deepEqual(engine.weightsFor(20), engine.weightsFor(50));
  close(engine.weightsFor(20).content, 5 / 19);
  for (let n = 1; n <= HISTORY_SIZE; n += 1) {
    const weights = engine.weightsFor(n);
    assert.ok(weights.content >= engine.weightsFor(n - 1).content);
    close(Object.values(weights).reduce((sum, value) => sum + value, 0), 1);
  }
  const custom = fixture({ defaults: { ...fixture().defaults, weightTransitionN: 10 } });
  assert.deepEqual(createEngine(custom).weightsFor(10), engine.weightsFor(20));
});

test('cold start: requested count and popularity reasons, including zero-score ties', () => {
  const engine = createEngine(fixture());
  const results = engine.recommend(EMPTY, { limit: 8, mmrLambda: 1 });
  assert.equal(results.length, 8);
  assert.equal(engine.recommend(EMPTY).length, 3);
  assert.deepEqual(results.map(result => result.movieId), [10, 20, 30, 40, 50, 60, 70, 80]);
  for (const result of results) {
    assert.equal(result.reason, ko.reason.popularity);
    assert.equal(result.dominant, 'popularity');
  }
  close(results[0].score, 13 / 14);
});

test('CF: accumulate all rated-neighbor contributions without a denominator', () => {
  const catalog = fixture();
  const scores = collaborativeScores(catalog, Float32Array.of(0, 1, 2), Float32Array.of(5, 5, 5));
  assert.ok(scores instanceof Float32Array);
  close(scores[3], 2.625);
  close(scores[4], 0.75);
  assert.ok(scores[3] > scores[4]);
  const negative = collaborativeScores(catalog, Float32Array.of(0), Float32Array.of(1));
  close(negative[3], -1.25);
  assert.equal(negative[0], 0);
  assert.deepEqual(Array.from(collaborativeScores(catalog, new Float32Array(), new Float32Array())), Array(8).fill(0));
});

test('SVD: bias-centered fold-in uses the rated count and includes mean and bias', () => {
  const catalog = fixture({
    itemBias: Float32Array.of(0.5, -0.5, 0.25, 0, 0, 0, 0, 0),
    itemFactors: Float32Array.of(1, 0, 0, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
  });
  const scores = svdScores(catalog, Float32Array.of(0, 1), Float32Array.of(5, 1));
  close(scores[0], 4.25);
  close(scores[1], -0.5);
  close(scores[2], 2.5);
  close(scores[3], 3);
  const cold = svdScores(catalog, new Float32Array(), new Float32Array());
  close(cold[0], 3.5);
  close(cold[1], 2.5);
});

test('Content: mean-centered profile, L2 normalization, signed affinity, and zero profile', () => {
  const catalog = fixture();
  const scores = contentScores(catalog, Float32Array.of(0, 5), Float32Array.of(5, 2));
  close(scores[0], 2 / Math.sqrt(5));
  close(scores[5], -1 / Math.sqrt(5));
  const neutral = contentScores(catalog, Float32Array.of(0), Float32Array.of(3));
  assert.deepEqual(Array.from(neutral), Array(8).fill(0));
  const affinity = createEngine(catalog).genreAffinity({ ratings: new Map([[10, 5], [60, 2]]), blocked: new Set() });
  assert.deepEqual(affinity.map(entry => entry.genre), ['액션', '로맨스']);
  close(affinity[0].value, 2 / Math.sqrt(5));
  close(affinity[1].value, -1 / Math.sqrt(5));
});

test('min-max: negative, constant, near-constant, and empty scores; preserve input', () => {
  const values = Float32Array.of(-2, 0, 2);
  assert.deepEqual(Array.from(minMax(values)), [0, 0.5, 1]);
  assert.deepEqual(Array.from(values), [-2, 0, 2]);
  assert.deepEqual(Array.from(minMax(Float32Array.of(7, 7))), [0, 0]);
  assert.deepEqual(Array.from(minMax(Float32Array.of(0, 1e-10))), [0, 0]);
  assert.equal(minMax(new Float32Array()).length, 0);
});

test('exclusions: rated, blocked, explicit IDs, and genre filter apply before candidate selection', () => {
  const catalog = fixture();
  const engine = createEngine(catalog);
  const profile = { ratings: new Map([[10, 5]]), blocked: new Set([20, 60]) };
  const options = { limit: 8, mmrLambda: 1, excludeIds: new Set([30]) };
  const results = engine.recommend(profile, options);
  assert.deepEqual(new Set(results.map(result => result.movieId)), new Set([40, 50, 70, 80]));
  const filtered = engine.recommend(profile, { ...options, genreFilter: 1 });
  assert.deepEqual(new Set(filtered.map(result => result.movieId)), new Set([70, 80]));
  for (const result of filtered) assert.deepEqual(result, results.find(entry => entry.movieId === result.movieId));
  assert.deepEqual(engine.recommend(profile, { genreFilter: 100 }), []);
  assert.deepEqual(engine.recommend(profile, { limit: 0 }), []);
  assert.deepEqual(engine.recommend({ ...EMPTY, blocked: new Set(catalog.itemIds) }), []);
});

test('MMR: lower lambda reduces same-genre concentration with asymmetric neighbor rows', () => {
  const catalog = fixture({
    neighborIds: Int32Array.of(
      -1, -1, -1, 10, 30, -1, 10, 20, -1, 10, 20, 30,
      10, 20, 30, -1, -1, -1, -1, -1, -1, -1, -1, -1,
    ),
    neighborSims: Float32Array.of(
      0, 0, 0, 0.99, 0.99, 0, 0.99, 0.99, 0, 0.99, 0.99, 0.99,
      0.99, 0.99, 0.99, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ),
  });
  const engine = createEngine(catalog);
  const relevant = engine.recommend(EMPTY, { limit: 3, mmrLambda: 1 });
  const diverse = engine.recommend(EMPTY, { limit: 3, mmrLambda: 0.5 });
  assert.deepEqual(relevant.map(result => result.movieId), [10, 20, 30]);
  assert.deepEqual(diverse.map(result => result.movieId), [10, 60, 70]);
  const actionShare = (results: typeof relevant) => results.filter(result => result.movieId <= 50).length / results.length;
  assert.ok(actionShare(diverse) < actionShare(relevant));
  assert.equal(new Set(diverse.map(result => result.movieId)).size, diverse.length);
});

test('attribution: dominant weighted scorer chooses CF title, SVD, or profile genre', () => {
  const profile = { ratings: new Map([[10, 5], [20, 5], [30, 5]]), blocked: new Set<number>() };
  const defaults = { ...fixture().defaults, weightTransitionN: 3 };
  const quiet = { defaults, popularity: new Float32Array(8) };
  const cf = createEngine(fixture(quiet)).recommend(profile, { mmrLambda: 1 })[0];
  assert.equal(cf.movieId, 40);
  assert.equal(cf.reason, ko.reason.cf('영화 20'));
  assert.equal(cf.dominant, 'cf');
  const noNeighbors = new Int32Array(24).fill(-1);
  const svd = createEngine(fixture({ ...quiet, neighborIds: noNeighbors,
    itemBias: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0) })).recommend(profile, { mmrLambda: 1 })[0];
  assert.equal(svd.dominant, 'svd');
  assert.equal(svd.reason, ko.reason.svd);
  const content = createEngine(fixture({ ...quiet, neighborIds: noNeighbors })).recommend(profile, { mmrLambda: 1 })[0];
  assert.equal(content.dominant, 'content');
  assert.equal(content.reason, ko.reason.content('액션'));
  close(cf.components.cf, 1);
  const weights = createEngine(fixture(quiet)).weightsFor(3);
  close(cf.score, weights.cf * cf.components.cf + weights.svd * cf.components.svd
    + weights.content * cf.components.content + weights.popularity * cf.components.popularity);
});

test('attribution: low ratings and unrelated high ratings cannot be described as liked evidence', async () => {
  const catalog = await loadCatalog();
  const profile = { ratings: new Map(catalog.movies.slice(0, 20).map(movie => [movie.id, 1])),
    blocked: new Set<number>() };
  const recommendations = createEngine(catalog).recommend(profile);
  assert.equal(recommendations.length, 20);
  assert.ok(recommendations.every(item => !item.reason.includes('높은 별점을 준')));
  const withoutNeighbors = fixture({ neighborIds: new Int32Array(24).fill(-1),
    popularity: new Float32Array(8), contentVectors: new Float32Array(16) });
  const unrelated = createEngine(withoutNeighbors).recommend({
    ratings: new Map([[10, 5]]), blocked: new Set(),
  });
  assert.ok(unrelated.every(item => !item.reason.includes('높은 별점을 준')));
});

test('immutability: profile, catalog buffers, and previous recommendations survive engine reuse', () => {
  const catalog = fixture();
  const engine = createEngine(catalog);
  const profile = Object.freeze({ ratings: new Map([[10, 5], [20, 1]]), blocked: new Set([30]) });
  const ratings = profile.ratings;
  const entries = [...ratings];
  const popularity = catalog.popularity.slice();
  const factors = catalog.itemFactors.slice();
  const vectors = catalog.contentVectors.slice();
  const first = engine.recommend(profile);
  const snapshot = structuredClone(first);
  engine.recommend(EMPTY);
  engine.genreAffinity(EMPTY);
  const repeated = engine.recommend(profile);
  assert.equal(profile.ratings, ratings);
  assert.deepEqual([...ratings], entries);
  assert.deepEqual([...profile.blocked], [30]);
  assert.deepEqual(catalog.popularity, popularity);
  assert.deepEqual(catalog.itemFactors, factors);
  assert.deepEqual(catalog.contentVectors, vectors);
  assert.deepEqual(first, snapshot);
  assert.deepEqual(repeated, first);
  assert.notEqual(repeated, first);
});

test('similarTo: preserves raw neighbor order and ignores padding and unknown IDs', () => {
  const engine = createEngine(fixture());
  assert.deepEqual(engine.similarTo(10, 5), [40, 50]);
  assert.deepEqual(engine.similarTo(10, 1), [40]);
  assert.deepEqual(engine.similarTo(10, 0), []);
  assert.deepEqual(engine.similarTo(999, 5), []);
  assert.deepEqual(engine.similarTo(40, 5), []);
});

test('validation: rejects nonfinite ratings and invalid options; ignores unknown rated movies', () => {
  const engine = createEngine(fixture());
  assert.throws(() => engine.recommend({ ...EMPTY, ratings: new Map([[10, NaN]]) }), /rating/i);
  for (const limit of [-1, 1.5, Infinity]) assert.throws(() => engine.recommend(EMPTY, { limit }), /limit/i);
  for (const mmrLambda of [-1, 2, NaN]) assert.throws(() => engine.recommend(EMPTY, { mmrLambda }), /lambda/i);
  assert.throws(() => engine.recommend(EMPTY, { genreFilter: -1 }), /genre/i);
  assert.throws(() => engine.weightsFor(-1), /interaction/i);
  assert.throws(() => engine.similarTo(10, -1), /limit/i);
  const unknown = { ...EMPTY, ratings: new Map([[999, 5]]) };
  assert.equal(engine.recommend(unknown).length, 3);
  assert.ok(engine.genreAffinity(unknown).every(entry => entry.value === 0));
});

test('MMR pool: configured capacity truncates after filtering; invalid capacity is rejected', () => {
  const defaults = { ...fixture().defaults, mmrPoolSize: 2 };
  const engine = createEngine(fixture({ defaults }));
  const results = engine.recommend(EMPTY, { limit: 8, mmrLambda: 1, excludeIds: new Set([10, 20]) });
  assert.deepEqual(results.map(result => result.movieId), [30, 40]);
  const invalidDefaults = { ...defaults, mmrPoolSize: 0 };
  assert.throws(() => createEngine(fixture({ defaults: invalidDefaults })), /pool/i);
});

test('buffer reuse: repeated recommendations allocate no new Float32Array storage', () => {
  const engine = createEngine(fixture());
  const Float32 = globalThis.Float32Array;
  let allocations = 0;
  globalThis.Float32Array = new Proxy(Float32, {
    construct(target, args) { allocations += 1; return Reflect.construct(target, args); },
  });
  try {
    engine.recommend({ ...EMPTY, ratings: new Map([[10, 5]]) });
    engine.recommend(EMPTY);
    engine.genreAffinity(EMPTY);
    assert.equal(allocations, 0);
  } finally {
    globalThis.Float32Array = Float32;
  }
});

test('real catalog: 800 movies, 50 ratings, 20 recommendations average below 30 ms', async context => {
  const catalog = await loadCatalog();
  assert.equal(catalog.movies.length, 800);
  const engine = createEngine(catalog);
  const ratings = new Map(Array.from(catalog.itemIds.subarray(0, HISTORY_SIZE), (id, i) => [id, i % 5 + 1]));
  const profile = { ratings, blocked: new Set<number>() };
  const started = performance.now();
  for (let run = 0; run < PERFORMANCE_RUNS; run += 1) {
    const results = engine.recommend(profile);
    assert.equal(results.length, catalog.defaults.topN);
    assert.ok(results.every(result => !ratings.has(result.movieId) && Number.isFinite(result.score)));
  }
  const average = (performance.now() - started) / PERFORMANCE_RUNS;
  context.diagnostic(`recommend(): ${average.toFixed(3)} ms average (${PERFORMANCE_RUNS} runs, ${HISTORY_SIZE} ratings, ${catalog.movies.length} movies; limit ${PERFORMANCE_LIMIT_MS} ms)`);
  assert.ok(average < PERFORMANCE_LIMIT_MS, `${average.toFixed(3)} ms >= ${PERFORMANCE_LIMIT_MS} ms`);
  assert.equal(engine.recommend(EMPTY, { limit: catalog.movies.length }).length, 200);
});
