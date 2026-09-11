// src/data/catalog.ts

import type {
  Blocks, Catalog, ContentVectorsData, Movie, NeighborsData,
  NumericRows, StatsData, SvdFactorsData,
} from './types';

const NOT_FOUND = -1;
const MAX_MOVIE_ID = 2_147_483_647;
let catalog: Catalog | undefined;

/** 首次成功加载和解析的耗时，单位为毫秒；加载前为 0。 */
export let loadDurationMs = 0;

interface Sources {
  readonly movies: readonly Movie[];
  readonly neighbors: NeighborsData;
  readonly svd: SvdFactorsData;
  readonly content: ContentVectorsData;
  readonly stats: StatsData;
}

function assertLength(values: readonly unknown[], expected: number, path: string): void {
  if (!Array.isArray(values) || values.length !== expected) {
    throw new Error(`${path}: expected ${expected} rows, received ${values?.length ?? 'non-array'}`);
  }
}

function positiveInteger(value: number, path: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${path}: expected a positive integer, received ${value}`);
  }
  return value;
}

function finiteNumber(value: number, path: string): number {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
    throw new Error(`${path}: expected a finite Float32 value, received ${value}`);
  }
  return value;
}

function readSources(): Sources {
  const movies = require('../../assets/data/movies.json') as readonly Movie[];
  const neighbors = require('../../assets/data/neighbors.json') as NeighborsData;
  const svd = require('../../assets/data/svd_factors.json') as SvdFactorsData;
  const content = require('../../assets/data/content_vectors.json') as ContentVectorsData;
  const stats = require('../../assets/data/stats.json') as StatsData;
  positiveInteger(movies.length, 'movies.json.length');
  const files = [
    ['neighbors.json', neighbors], ['svd_factors.json', svd],
    ['content_vectors.json', content], ['stats.json', stats],
  ] as const;
  for (const [name, data] of files) {
    assertLength(data.itemIds, movies.length, `${name}.itemIds`);
    data.itemIds.forEach((id, row) => {
      const expected = neighbors.itemIds[row];
      if (id !== expected) {
        throw new Error(`${name}.itemIds[${row}]: expected ${expected} (neighbors.json), received ${id}`);
      }
    });
  }
  return { movies, neighbors, svd, content, stats };
}

function buildIndex(movies: readonly Movie[], ids: readonly number[]): Catalog['indexOf'] {
  ids.forEach((id, row) => {
    if (!Number.isSafeInteger(id) || id < 0 || id > MAX_MOVIE_ID) {
      throw new Error(`neighbors.json.itemIds[${row}]: invalid Int32 movie ID ${id}`);
    }
    if (row > 0 && id <= ids[row - 1]) {
      throw new Error(`neighbors.json.itemIds[${row}]: expected ID > ${ids[row - 1]}, received ${id}`);
    }
    if (movies[row].id !== id) {
      throw new Error(`movies.json[${row}].id: expected ${id}, received ${movies[row].id}`);
    }
  });
  const lookup = new Int32Array(ids[ids.length - 1] + 1).fill(NOT_FOUND);
  ids.forEach((id, row) => { lookup[id] = row; });
  return (movieId: number): number =>
    Number.isInteger(movieId) && movieId >= 0 && movieId < lookup.length
      ? lookup[movieId]
      : NOT_FOUND;
}

function flatten<T extends Int32Array | Float32Array>(
  rows: NumericRows, count: number, stride: number, path: string,
  create: (length: number) => T, validate: (value: number, path: string) => number,
): T {
  assertLength(rows, count, path);
  const values = create(count * stride);
  rows.forEach((row, rowIndex) => {
    assertLength(row, stride, `${path}[${rowIndex}]`);
    row.forEach((value, col) => {
      values[rowIndex * stride + col] = validate(value, `${path}[${rowIndex}][${col}]`);
    });
  });
  return values;
}

function vector(values: readonly number[], count: number, path: string): Float32Array {
  assertLength(values, count, path);
  return Float32Array.from(values, (value, row) => finiteNumber(value, `${path}[${row}]`));
}

function copyBlocks(blocks: Blocks, dims: number): Blocks {
  return Object.freeze(Object.fromEntries(Object.entries(blocks).map(([name, block]) => {
    if (!Number.isInteger(block.start) || !Number.isInteger(block.stop)
      || block.start < 0 || block.stop <= block.start || block.stop > dims) {
      throw new Error(`content_vectors.json.blocks.${name}: invalid [${block.start}, ${block.stop}) for ${dims} dimensions`);
    }
    return [name, Object.freeze({ ...block })];
  })));
}

function copyMovies(movies: readonly Movie[]): readonly Movie[] {
  return Object.freeze(movies.map(movie => Object.freeze({
    ...movie,
    genres: Object.freeze([...movie.genres]),
    genreIds: Object.freeze([...movie.genreIds]),
    directors: Object.freeze([...movie.directors]),
    cast: Object.freeze([...movie.cast]),
  })));
}

function parseNeighbors(source: Sources, indexOf: Catalog['indexOf']) {
  const { neighbors, movies } = source;
  assertLength(neighbors.neighborIds, movies.length, 'neighbors.json.neighborIds');
  const topK = positiveInteger(neighbors.neighborIds[0]?.length, 'neighbors.json.topK');
  const validateId = (id: number, path: string): number => {
    if (id !== NOT_FOUND && indexOf(id) === NOT_FOUND) {
      throw new Error(`${path}: unregistered neighbor ID ${id}`);
    }
    return id;
  };
  return {
    topK,
    neighborIds: flatten(neighbors.neighborIds, movies.length, topK,
      'neighbors.json.neighborIds', length => new Int32Array(length), validateId),
    neighborSims: flatten(neighbors.neighborSims, movies.length, topK,
      'neighbors.json.neighborSims', length => new Float32Array(length), finiteNumber),
  };
}

function parseMetadata(source: Sources) {
  const { content, stats, movies } = source;
  const popularity = vector(stats.popularity, movies.length, 'stats.json.popularity');
  stats.popularity.forEach((value, row) => {
    if (value < 0 || value > 1) {
      throw new Error(`stats.json.popularity[${row}]: expected [0, 1], received ${value}`);
    }
  });
  const { weightTransitionN, mmrLambda, mmrPoolSize, topN, implicitThreshold, cfNeutralRating } = stats.recommender;
  positiveInteger(weightTransitionN, 'stats.json.recommender.weightTransitionN');
  positiveInteger(topN, 'stats.json.recommender.topN');
  positiveInteger(mmrPoolSize, 'stats.json.recommender.mmrPoolSize');
  finiteNumber(implicitThreshold, 'stats.json.recommender.implicitThreshold');
  finiteNumber(cfNeutralRating, 'stats.json.recommender.cfNeutralRating');
  if (!Number.isFinite(mmrLambda) || mmrLambda < 0 || mmrLambda > 1) {
    throw new Error(`stats.json.recommender.mmrLambda: expected [0, 1], received ${mmrLambda}`);
  }
  return {
    popularity,
    blocks: copyBlocks(content.blocks, content.dims),
    labels: Object.freeze({
      genresEn: Object.freeze([...stats.labels.genresEn]),
      genresKo: Object.freeze([...stats.labels.genresKo]),
      decades: Object.freeze([...stats.labels.decades]),
      people: Object.freeze([...stats.labels.people]),
    }),
    defaults: Object.freeze({ ...stats.recommender }),
    attribution: stats.attribution,
  };
}

function parseCatalog(): Omit<Catalog, 'loadDurationMs'> {
  const source = readSources();
  const { movies, neighbors, svd, content } = source;
  const indexOf = buildIndex(movies, neighbors.itemIds);
  const nFactors = positiveInteger(svd.nFactors, 'svd_factors.json.nFactors');
  const contentDims = positiveInteger(content.dims, 'content_vectors.json.dims');
  return {
    movies: copyMovies(movies),
    itemIds: Int32Array.from(neighbors.itemIds),
    indexOf,
    ...parseNeighbors(source, indexOf),
    nFactors,
    globalMean: finiteNumber(svd.globalMean, 'svd_factors.json.globalMean'),
    itemBias: vector(svd.itemBias, movies.length, 'svd_factors.json.itemBias'),
    itemFactors: flatten(svd.itemFactors, movies.length, nFactors,
      'svd_factors.json.itemFactors', length => new Float32Array(length), finiteNumber),
    contentDims,
    contentVectors: flatten(content.vectors, movies.length, contentDims,
      'content_vectors.json.vectors', length => new Float32Array(length), finiteNumber),
    ...parseMetadata(source),
  };
}

/**
 * 加载并缓存静态目录；校验失败时拒绝 Promise，缓存保持未加载状态。
 * @returns 共享 Catalog；无参数。首次时间/空间 O(N(K + F + D) + M)，缓存命中 O(1)。
 * N 为电影数，K/F/D 为矩阵步长，M 为最大电影 ID。
 */
export async function loadCatalog(): Promise<Catalog> {
  if (catalog) return catalog;
  const startedAt = performance.now();
  const parsed = parseCatalog();
  loadDurationMs = performance.now() - startedAt;
  catalog = Object.freeze({ ...parsed, loadDurationMs });
  return catalog;
}

/**
 * 获取已加载的目录；未加载时抛错。
 * @returns 共享 Catalog；无参数；时间/额外空间 O(1)。
 */
export function getCatalog(): Catalog {
  if (!catalog) throw new Error('Catalog is not loaded; call loadCatalog() first.');
  return catalog;
}

/** @returns 目录是否已成功加载；无参数；时间/额外空间 O(1)。 */
export function isCatalogLoaded(): boolean {
  return catalog !== undefined;
}
