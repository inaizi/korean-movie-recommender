// src/recommender/contributions.ts
import type { ScorerName, Weights } from './types';

/** 与归因使用相同的 weight × normalizedScore，转换为总和为一的贡献份额。 */
export function contributionShares(
  scores: Readonly<Record<ScorerName, number>>, weights: Weights,
): Readonly<Record<ScorerName, number>> {
  const contribution = (key: ScorerName) => {
    const value = scores[key] * weights[key];
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  };
  const values = {
    cf: contribution('cf'), svd: contribution('svd'),
    content: contribution('content'), popularity: contribution('popularity'),
  };
  const total = Object.values(values).reduce((sum, value) => sum + value, 0);
  if (total === 0) return values;
  return {
    cf: values.cf / total, svd: values.svd / total,
    content: values.content / total, popularity: values.popularity / total,
  };
}
