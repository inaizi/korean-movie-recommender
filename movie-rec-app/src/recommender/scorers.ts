// src/recommender/scorers.ts

import type { Catalog } from '../data/types';
import { contentProfile, foldIn, NORMALIZATION_EPSILON } from './profile';

/**
 * CF(i) = Σ sim(j, i) (r_j - c)，c 来自导出的 cfNeutralRating。
 * @param catalog 邻居 ID、相似度及默认阈值，只读。
 * @param ratedIndices 已评分电影的目录行下标。
 * @param ratedValues 对应的评分。
 * @param output 可选的独占 M 维输出，不与输入重叠。
 * @returns 相似度加权累加分数，未归一化；没有相似度分母。
 * 累加时间 O(RK)，输出清零 O(M)；默认空间 O(M)，复用时额外空间 O(1)。
 */
export function collaborativeScores(
  catalog: Catalog, ratedIndices: Float32Array, ratedValues: Float32Array,
  output = new Float32Array(catalog.itemIds.length),
): Float32Array {
  output.fill(0);
  const neutral = catalog.defaults.cfNeutralRating;
  for (let item = 0; item < ratedIndices.length; item += 1) {
    const start = ratedIndices[item] * catalog.topK;
    const residual = Math.fround(ratedValues[item] - neutral);
    for (let offset = start; offset < start + catalog.topK; offset += 1) {
      const row = catalog.indexOf(catalog.neighborIds[offset]);
      if (row < 0) continue;
      output[row] += Math.fround(catalog.neighborSims[offset] * residual);
    }
  }
  return output;
}

function matrixScores(
  matrix: Float32Array, vector: Float32Array, output: Float32Array,
): Float32Array {
  for (let row = 0; row < output.length; row += 1) {
    let dot = 0;
    const offset = row * vector.length;
    for (let dim = 0; dim < vector.length; dim += 1) {
      dot = Math.fround(dot + Math.fround(matrix[offset + dim] * vector[dim]));
    }
    output[row] = dot;
  }
  return output;
}

/**
 * 折叠用户隐向量后计算 SVD(i) = μ + b_i + p_u · Q[i]。
 * @param catalog 只读物品隐因子、偏置和全局均分。
 * @param ratedIndices 目录内评分行下标。
 * @param ratedValues 对应评分。
 * @param output 可选的独占 M 维分数输出。
 * @param factors 可选的独占 F 维用户隐向量工作区。
 * @returns 未归一化的 SVD 分数，空历史取 μ + b_i。
 * 时间 O((R + M)F)，默认空间 O(M + F)，复用时额外空间 O(1)。
 */
export function svdScores(
  catalog: Catalog, ratedIndices: Float32Array, ratedValues: Float32Array,
  output = new Float32Array(catalog.itemIds.length),
  factors = new Float32Array(catalog.nFactors),
): Float32Array {
  foldIn(catalog, ratedIndices, ratedValues, factors);
  matrixScores(catalog.itemFactors, factors, output);
  const mean = Math.fround(catalog.globalMean);
  for (let row = 0; row < output.length; row += 1) {
    output[row] += Math.fround(mean + catalog.itemBias[row]);
  }
  return output;
}

/**
 * Content(i) = L2-normalize(Σ(r_j - μ) contentVec[j]) · contentVec[i]。
 * @param catalog 只读内容矩阵及全局均分。
 * @param ratedIndices 目录内评分行下标。
 * @param ratedValues 对应评分。
 * @param output 可选的独占 M 维分数输出。
 * @param profile 可选的独占 D 维内容画像工作区，调用后保留画像。
 * @returns 画像点积分数；零画像返回全零。
 * 时间 O((R + M)D)，默认空间 O(M + D)，复用时额外空间 O(1)。
 */
export function contentScores(
  catalog: Catalog, ratedIndices: Float32Array, ratedValues: Float32Array,
  output = new Float32Array(catalog.itemIds.length),
  profile = new Float32Array(catalog.contentDims),
): Float32Array {
  contentProfile(catalog, ratedIndices, ratedValues, profile);
  return matrixScores(catalog.contentVectors, profile, output);
}

/**
 * min-max = (value - min) / (max - min)，极差小于 epsilon 时全零。
 * @param values 按全目录排列的分数，在排除及过滤之前归一化。
 * @param output 可选输出；可与 values 相同以进行原地归一化。
 * @returns [0, 1] 分数；省略 output 时保持输入不变。
 * 时间 O(M)，默认空间 O(M)，复用时额外空间 O(1)。
 */
export function minMax(values: Float32Array, output = new Float32Array(values.length)): Float32Array {
  if (values.length === 0) return output;
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  const range = high - low;
  if (range < NORMALIZATION_EPSILON) return output.fill(0);
  const divisor = Math.fround(range);
  for (let row = 0; row < values.length; row += 1) {
    output[row] = Math.fround(values[row] - low) / divisor;
  }
  return output;
}
