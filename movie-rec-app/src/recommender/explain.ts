// src/recommender/explain.ts

import type { Catalog } from '../data/types';
import { ko } from '../i18n/ko';
import { directedSimilarity } from './diversify';
import type { RatedInputs, Recommendation, ScoreBuffers, ScorerName, Weights } from './types';

/** Python attribute 中贡献并列时的分项顺序。 */
const SCORER_NAMES: readonly ScorerName[] = ['cf', 'svd', 'content', 'popularity'];

/**
 * 对 weight × normalizedScore 取最大值。
 * @param components 当前物品的四个归一化分数。
 * @param weights 用户动态权重。
 * @param coldStart 是否为空评分历史；空历史的全零并列归因为 popularity。
 * @returns 主导分项；其他并列遵循 Python SCORER_NAMES 顺序。
 * 时间/额外空间 O(1)，不修改输入。
 */
export function dominantScorer(
  components: Recommendation['components'], weights: Weights, coldStart: boolean,
): ScorerName {
  if (coldStart) return 'popularity';
  let dominant: ScorerName = 'cf';
  let maximum = -Infinity;
  for (const name of SCORER_NAMES) {
    const contribution = weights[name] * components[name];
    if (contribution > maximum) {
      maximum = contribution;
      dominant = name;
    }
  }
  return dominant;
}

function contributingTitle(catalog: Catalog, row: number, rated: RatedInputs): string | null {
  const neutral = catalog.defaults.cfNeutralRating;
  let maximum = 0;
  let source: number | null = null;
  for (let item = 0; item < rated.indices.length; item += 1) {
    if (rated.values[item] < catalog.defaults.implicitThreshold || rated.values[item] <= neutral) continue;
    const ratedRow = rated.indices[item];
    const similarity = directedSimilarity(catalog, ratedRow, row);
    if (similarity <= 0) continue;
    const contribution = Math.fround(similarity * Math.fround(rated.values[item] - neutral));
    if (contribution > maximum) {
      maximum = contribution;
      source = ratedRow;
    }
  }
  return source === null ? null : catalog.movies[source].title;
}

/**
 * @param catalog 内容特征的 genre 分块及韩语标签。
 * @param profile 已完成 L2 归一化的内容画像，只读。
 * @returns 画像中权重最高的韩语类型，并列时取标签顺序第一项。
 * 无 genre 分块或标签时为空字符串；时间 O(G)，额外空间 O(1)。
 */
export function preferredGenre(catalog: Catalog, profile: Float32Array): string {
  const block = catalog.blocks.genre;
  if (!block) return '';
  const count = Math.min(block.stop - block.start, catalog.labels.genresKo.length);
  let best = -1;
  let maximum = -Infinity;
  for (let genre = 0; genre < count; genre += 1) {
    if (profile[block.start + genre] > maximum) {
      maximum = profile[block.start + genre];
      best = genre;
    }
  }
  return catalog.labels.genresKo[best] ?? '';
}

function renderReason(
  catalog: Catalog, row: number, dominant: ScorerName, rated: RatedInputs, genre: string,
): string {
  switch (dominant) {
    case 'cf': {
      const title = contributingTitle(catalog, row, rated);
      return title === null ? ko.reason.cfGeneral : ko.reason.cf(title);
    }
    case 'svd': return ko.reason.svd;
    case 'content': return ko.reason.content(genre);
    case 'popularity': return ko.reason.popularity;
  }
}

/**
 * 将缓冲区中一个物品的分项复制为带韩语理由的结果快照。
 * @param catalog 片名及 MovieLens ID。
 * @param row 结果的目录行下标。
 * @param score MMR 重排前的混合分。
 * @param buffers 四个全目录归一化分项，只读。
 * @param weights 本次推荐的归一化权重。
 * @param rated 本次评分行下标及评分，只读。
 * @param genre 内容画像中权重最高的韩语类型。
 * @param coldStart 用户是否没有评分历史。
 * @returns 独立对象；CF 理由取有向累加贡献最大的已评分片名。
 * 时间 O(RK)，其他理由为 O(1)；输出空间 O(1)。
 */
export function explainRecommendation(
  catalog: Catalog, row: number, score: number, buffers: ScoreBuffers,
  weights: Weights, rated: RatedInputs, genre: string, coldStart: boolean,
): Recommendation {
  const components = {
    cf: buffers.cf[row], svd: buffers.svd[row],
    content: buffers.content[row], popularity: buffers.popularity[row],
  };
  const dominant = dominantScorer(components, weights, coldStart);
  return {
    movieId: catalog.itemIds[row], score, components, dominant,
    reason: renderReason(catalog, row, dominant, rated, genre),
  };
}
