// src/recommender/profile.ts

import type { Catalog } from '../data/types';
import type { GenreAffinity, RatedInputs, UserProfile } from './types';

/** Python hybrid.py 中的零向量及常量分数容差。 */
export const NORMALIZATION_EPSILON = 1e-9;
/** MovieLens 评分输入的数值范围。 */
const RATING_SCHEMA = { min: 0.5, max: 5 } as const;

function validateRating(value: number): number {
  if (!Number.isFinite(value) || value < RATING_SCHEMA.min || value > RATING_SCHEMA.max) {
    throw new RangeError(`rating: expected a finite value in [${RATING_SCHEMA.min}, ${RATING_SCHEMA.max}]`);
  }
  return value;
}

/**
 * 将评分映射为目录行下标，目录外的电影被忽略。
 * @param catalog 只读目录及 ID 查表函数。
 * @param profile 只读用户快照；有效评分必须符合 RATING_SCHEMA。
 * @param indices 可选的独占行下标缓冲区，容量至少为目录大小。
 * @param values 可选的独占评分缓冲区，容量至少为目录大小。
 * @returns 有效部分的 Float32 视图；传入缓冲区时写入该缓冲区。
 * 时间 O(R)，额外空间 O(1)；省略缓冲区时分配 O(M)。
 */
export function collectRatings(
  catalog: Catalog, profile: UserProfile,
  indices = new Float32Array(catalog.itemIds.length),
  values = new Float32Array(catalog.itemIds.length),
): RatedInputs {
  let count = 0;
  for (const [movieId, rating] of profile.ratings) {
    const row = catalog.indexOf(movieId);
    if (row < 0) continue;
    indices[count] = row;
    values[count] = validateRating(rating);
    count += 1;
  }
  return { indices: indices.subarray(0, count), values: values.subarray(0, count) };
}

/**
 * 内容画像 = Σ(r_i - μ) contentVec[i]，再进行 L2 归一化。
 * @param catalog 内容矩阵与 globalMean。
 * @param ratedIndices 有效目录行下标。
 * @param ratedValues 与下标对应的评分。
 * @param output 可选的独占 D 维输出；不与输入矩阵重叠。
 * @returns 归一化画像；范数不超过 epsilon 时保留原向量。
 * 时间 O(RD + D)；默认空间 O(D)，传入输出时额外空间 O(1)。
 */
export function contentProfile(
  catalog: Catalog, ratedIndices: Float32Array, ratedValues: Float32Array,
  output = new Float32Array(catalog.contentDims),
): Float32Array {
  output.fill(0);
  const mean = Math.fround(catalog.globalMean);
  for (let item = 0; item < ratedIndices.length; item += 1) {
    const offset = ratedIndices[item] * catalog.contentDims;
    const residual = Math.fround(ratedValues[item] - mean);
    for (let dim = 0; dim < output.length; dim += 1) {
      output[dim] += Math.fround(residual * catalog.contentVectors[offset + dim]);
    }
  }
  let squaredNorm = 0;
  for (const value of output) squaredNorm += value * value;
  const norm = Math.fround(Math.sqrt(squaredNorm));
  if (norm > NORMALIZATION_EPSILON) {
    for (let dim = 0; dim < output.length; dim += 1) output[dim] /= norm;
  }
  return output;
}

/**
 * SVD 折叠：p_u = Σ(r_i - μ - b_i) Q[i] / max(1, R)。
 * @param catalog 物品因子、偏置、全局均分。
 * @param ratedIndices 目录内评分的行下标；分母只统计这些行。
 * @param ratedValues 对应评分。
 * @param output 可选的独占 F 维输出；不与目录数据重叠。
 * @returns 用户隐向量；空历史返回全零。
 * 时间 O(RF + F)；默认空间 O(F)，传入输出时额外空间 O(1)。
 */
export function foldIn(
  catalog: Catalog, ratedIndices: Float32Array, ratedValues: Float32Array,
  output = new Float32Array(catalog.nFactors),
): Float32Array {
  output.fill(0);
  const mean = Math.fround(catalog.globalMean);
  for (let item = 0; item < ratedIndices.length; item += 1) {
    const row = ratedIndices[item];
    const residual = Math.fround(Math.fround(ratedValues[item] - mean) - catalog.itemBias[row]);
    const offset = row * catalog.nFactors;
    for (let factor = 0; factor < output.length; factor += 1) {
      output[factor] += Math.fround(residual * catalog.itemFactors[offset + factor]);
    }
  }
  const denominator = Math.max(1, ratedIndices.length);
  for (let factor = 0; factor < output.length; factor += 1) output[factor] /= denominator;
  return output;
}

/**
 * 将归一化内容画像中的 genre 分块映射为韩语类型偏好。
 * @param catalog genre 分块的偏移量及 genresKo 标签。
 * @param profile D 维内容画像，只读。
 * @returns 新的偏好数组，按值降序，值并列时保留标签顺序。
 * 时间 O(G log G)，输出空间 O(G)；未声明 genre 分块时为空数组。
 */
export function genreAffinities(catalog: Catalog, profile: Float32Array): GenreAffinity[] {
  const block = catalog.blocks.genre;
  if (!block) return [];
  return catalog.labels.genresKo
    .slice(0, block.stop - block.start)
    .map((genre, index) => ({ genre, value: profile[block.start + index] }))
    .sort((left, right) => right.value - left.value);
}
