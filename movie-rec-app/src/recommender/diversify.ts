// src/recommender/diversify.ts

import type { Catalog } from '../data/types';
import type { RecommendOptions, UserProfile } from './types';

/** MMR 的独占工作区，在引擎创建时分配。 */
export interface MmrWorkspace {
  readonly selected: Float32Array;
  readonly redundancy: Float32Array;
  readonly taken: Float32Array;
  readonly values: Float32Array;
}

/**
 * @param capacity 候选池容量。
 * @returns 独立的 Float32 工作区；时间/空间 O(P)，P 为容量。
 */
export function createMmrWorkspace(capacity: number): MmrWorkspace {
  return {
    selected: new Float32Array(capacity),
    redundancy: new Float32Array(capacity),
    taken: new Float32Array(capacity),
    values: new Float32Array(capacity),
  };
}

/**
 * @param catalog 只读 Top-K 邻居表。
 * @param source 源电影的目录行下标。
 * @param target 目标电影的目录行下标。
 * @returns 有向邻居相似度；表外为 0。时间 O(K)，额外空间 O(1)。
 */
export function directedSimilarity(catalog: Catalog, source: number, target: number): number {
  const movieId = catalog.itemIds[target];
  const start = source * catalog.topK;
  for (let offset = start; offset < start + catalog.topK; offset += 1) {
    if (catalog.neighborIds[offset] === movieId) return catalog.neighborSims[offset];
  }
  return 0;
}

/**
 * @param catalog 只读邻居表。
 * @param left 第一部电影的目录行下标。
 * @param right 第二部电影的目录行下标。
 * @returns max(sim(left, right), sim(right, left))，对应 Python 的对称矩阵。
 * 同一电影相似度为 0；时间 O(K)，额外空间 O(1)。
 */
export function itemSimilarity(catalog: Catalog, left: number, right: number): number {
  if (left === right) return 0;
  return Math.max(directedSimilarity(catalog, left, right), directedSimilarity(catalog, right, left));
}

/**
 * 先排除历史、屏蔽和过滤项，再按混合分截取 Top-P。
 * @param catalog 目录元数据。
 * @param scores 按全目录归一化的混合分，只读。
 * @param profile 已评分与屏蔽集合，只读。
 * @param options 额外排除集合与类型过滤条件。
 * @param poolSize 候选池容量 P。
 * @param output 独占 M 维行下标工作区。
 * @returns 候选池视图，分数并列时按目录顺序。
 * 时间 O(M log M)，额外空间 O(1)，排序使用传入工作区。
 */
export function selectCandidates(
  catalog: Catalog, scores: Float32Array, profile: UserProfile,
  options: RecommendOptions, poolSize: number, output: Float32Array,
): Float32Array {
  let count = 0;
  for (let row = 0; row < catalog.itemIds.length; row += 1) {
    const id = catalog.itemIds[row];
    if (profile.ratings.has(id) || profile.blocked.has(id) || options.excludeIds?.has(id)) continue;
    if (options.genreFilter !== undefined && !catalog.movies[row].genreIds.includes(options.genreFilter)) continue;
    output[count] = row;
    count += 1;
  }
  const candidates = output.subarray(0, count);
  candidates.sort((left, right) => scores[right] - scores[left] || left - right);
  return candidates.subarray(0, Math.min(poolSize, count));
}

function updateRedundancy(
  catalog: Catalog, candidates: Float32Array, chosen: number, work: MmrWorkspace,
): void {
  for (let index = 0; index < candidates.length; index += 1) {
    if (work.taken[index]) continue;
    work.redundancy[index] = Math.max(
      work.redundancy[index], itemSimilarity(catalog, chosen, candidates[index]),
    );
  }
}

function bestCandidate(
  scores: Float32Array, candidates: Float32Array, lambda: number, work: MmrWorkspace,
): number {
  let best = -1;
  let maximum = -Infinity;
  for (let index = 0; index < candidates.length; index += 1) {
    if (work.taken[index]) continue;
    const relevance = Math.fround(Math.fround(lambda) * scores[candidates[index]]);
    const penalty = Math.fround(Math.fround(1 - lambda) * work.redundancy[index]);
    work.values[index] = relevance - penalty;
    if (work.values[index] > maximum) {
      maximum = work.values[index];
      best = index;
    }
  }
  return best;
}

/**
 * 贪心 MMR(i) = λ score(i) - (1 - λ) max_selected sim(i, j)。
 * @param catalog 只读邻居表；表外物品对相似度为 0。
 * @param scores 原始混合分，只读。
 * @param candidates 按混合分降序的候选池，只读。
 * @param lambda 相关性权重，范围 [0, 1]。
 * @param limit 最多返回条数 L。
 * @param work 可选的独占候选池工作区；容量至少为 P。
 * @returns 工作区中已选择的目录行下标视图；不修改原始混合分。
 * 时间 O(LPK)，默认空间 O(P)，复用时额外空间 O(1)。
 */
export function mmrRerank(
  catalog: Catalog, scores: Float32Array, candidates: Float32Array,
  lambda: number, limit: number, work = createMmrWorkspace(candidates.length),
): Float32Array {
  const size = Math.min(limit, candidates.length);
  work.redundancy.fill(0);
  work.taken.fill(0);
  if (lambda === 1) {
    work.selected.set(candidates.subarray(0, size));
    return work.selected.subarray(0, size);
  }
  for (let count = 0; count < size; count += 1) {
    const best = bestCandidate(scores, candidates, lambda, work);
    const chosen = candidates[best];
    work.selected[count] = chosen;
    work.taken[best] = 1;
    if (count + 1 < size) updateRedundancy(catalog, candidates, chosen, work);
  }
  return work.selected.subarray(0, size);
}
