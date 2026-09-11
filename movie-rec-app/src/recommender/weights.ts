// src/recommender/weights.ts

import type { ScoreBuffers, Weights } from './types';

/** Python dynamic_weights 中 CF 随过渡进度增长的系数。 */
const CF_GROWTH = 0.40;
/** Python dynamic_weights 中 SVD 随过渡进度增长的系数。 */
const SVD_GROWTH = 0.25;
/** Python dynamic_weights 中内容权重随过渡进度增长的系数。 */
const CONTENT_GROWTH = 0.20;
/** 内容权重的起始值。 */
const CONTENT_BASE = 0.05;
/** 热度权重随过渡进度衰减的系数。 */
const POPULARITY_DECAY = 0.60;
/** 热度权重在过渡结束后的原始值。 */
const POPULARITY_BASE = 0.05;

/** 用户交互计数的输入约束。 */
const COUNT_SCHEMA = {
  min: 0,
  max: Number.MAX_SAFE_INTEGER,
} as const;

function validateCount(value: number, name: string): void {
  if (!Number.isSafeInteger(value)
    || value < COUNT_SCHEMA.min
    || value > COUNT_SCHEMA.max) {
    throw new RangeError(`${name}: expected a nonnegative safe integer`);
  }
}

/**
 * 计算随评分数变化的四项权重。
 *
 * t = min(n / max(1, N), 1)。
 * raw = (0.40t, 0.25t, 0.20t + 0.05, 0.60(1 - t) + 0.05)。
 * 返回 raw / sum(raw)，四项之和为 1。
 *
 * 边界权重：
 * n = 0 时，cf = svd = 0。
 * n = 0 时，content = 1/14，popularity = 13/14。
 * n >= N 时，cf = 8/19，svd = 5/19。
 * n >= N 时，content = 5/19，popularity = 1/19。
 * N = 0 按 Python 的 max(1, N) 处理。
 *
 * @param interactionCount 评分条数 n，包含目录外的历史记录。
 * @param transitionN 权重完成过渡的条数 N，取目录默认参数。
 * @returns 新的权重对象；内容权重随 n 单调递增，到 N 后保持不变。
 * @throws RangeError 计数不是非负安全整数。
 * 时间 O(1)，输出空间 O(1)，不读取或修改外部状态。
 */
export function dynamicWeights(interactionCount: number, transitionN: number): Weights {
  validateCount(interactionCount, 'interactionCount');
  validateCount(transitionN, 'weightTransitionN');
  const progress = Math.min(interactionCount / Math.max(1, transitionN), 1);
  const cf = CF_GROWTH * progress;
  const svd = SVD_GROWTH * progress;
  const content = CONTENT_GROWTH * progress + CONTENT_BASE;
  const popularity = POPULARITY_DECAY * (1 - progress) + POPULARITY_BASE;
  const total = cf + svd + content + popularity;
  return {
    cf: cf / total,
    svd: svd / total,
    content: content / total,
    popularity: popularity / total,
  };
}

/**
 * 四个归一化分项按动态权重线性合成。
 *
 * score(i) = α CF(i) + β SVD(i) + γ Content(i) + δ Pop(i)。
 * 乘法与逐项相加以 Float32 精度计算，对应 Python hybrid_scores。
 *
 * @param components 按同一目录行顺序排列的四个 Float32 分项，只读。
 * @param weights 已归一化权重，字段与 components 对应。
 * @param output 可选的独占 M 维分数缓冲区，不与分项缓冲区重叠。
 * @returns 混合分数；传入 output 时写入并返回该缓冲区。
 * 时间 O(M)，默认空间 O(M)；传入缓冲区时额外空间 O(1)。
 */
export function blendScores(
  components: ScoreBuffers,
  weights: Weights,
  output = new Float32Array(components.cf.length),
): Float32Array {
  const cfWeight = Math.fround(weights.cf);
  const svdWeight = Math.fround(weights.svd);
  const contentWeight = Math.fround(weights.content);
  const popularityWeight = Math.fround(weights.popularity);
  for (let row = 0; row < output.length; row += 1) {
    const cf = Math.fround(cfWeight * components.cf[row]);
    const svd = Math.fround(svdWeight * components.svd[row]);
    const content = Math.fround(contentWeight * components.content[row]);
    const popularity = Math.fround(popularityWeight * components.popularity[row]);
    const collaborative = Math.fround(cf + svd);
    const personalized = Math.fround(collaborative + content);
    output[row] = personalized + popularity;
  }
  return output;
}
