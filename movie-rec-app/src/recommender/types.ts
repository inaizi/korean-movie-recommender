// src/recommender/types.ts

/** 四个归一化分项的名称；归因并列顺序为 cf、svd、content、popularity。 */
export type ScorerName = 'cf' | 'svd' | 'content' | 'popularity';

/** 用户评分与屏蔽快照；引擎只读取集合。 */
export interface UserProfile {
  /** MovieLens 电影 ID 到 [0.5, 5] 评分的映射。 */
  readonly ratings: ReadonlyMap<number, number>;
  /** 不出现在推荐结果中的电影 ID。 */
  readonly blocked: ReadonlySet<number>;
}

/** 动态混合权重，四项之和为 1。 */
export interface Weights {
  /** 相似度加权累加的权重。 */
  readonly cf: number;
  /** SVD 折叠预测的权重。 */
  readonly svd: number;
  /** 内容画像余弦的权重。 */
  readonly content: number;
  /** 热度的权重。 */
  readonly popularity: number;
}

/** 推荐结果；分数和分项均为脱离工作缓冲区的数值快照。 */
export interface Recommendation {
  /** MovieLens 电影 ID。 */
  readonly movieId: number;
  /** MMR 重排前的加权混合分。 */
  readonly score: number;
  /** 通过 ko.reason 渲染的韩语推荐理由。 */
  readonly reason: string;
  /** weight × normalizedScore 最大的分项。 */
  readonly dominant: ScorerName;
  /** 各分项的 min-max 归一化分数，未乘权重。 */
  readonly components: Readonly<Record<ScorerName, number>>;
}

/** 单次推荐的过滤及重排参数。 */
export interface RecommendOptions {
  /** 最多返回条数，默认 catalog.defaults.topN；0 返回空数组。 */
  readonly limit?: number;
  /** MMR 相关性权重 [0, 1]，默认 catalog.defaults.mmrLambda。 */
  readonly mmrLambda?: number;
  /** 只保留包含此 genreId 的电影。 */
  readonly genreFilter?: number;
  /** 本次请求额外排除的电影 ID。 */
  readonly excludeIds?: ReadonlySet<number>;
}

/** 内容画像的 genre 分块，保留带符号的 L2 归一化坐标。 */
export interface GenreAffinity {
  /** 韩语类型名。 */
  readonly genre: string;
  /** 内容画像中对应的坐标值。 */
  readonly value: number;
}

/** 引擎同步复用私有缓冲区，不修改 Catalog 或 UserProfile。 */
export interface Engine {
  /**
   * 归一化四项打分后加权并执行 MMR，返回独立的新数组。
   * @param profile 评分及屏蔽快照。
   * @param options 条数、MMR 权重及过滤条件。
   * @returns 排除已评分及屏蔽项的结果；无候选时为空数组。
   * 时间 O(RK + (R + M)(F + D) + M log M + LPK)，额外输出空间 O(L)。
   * R/M/K/F/D/L/P 分别为历史数、目录数、邻居数、因子数、内容维度、条数、候选池大小。
   */
  recommend(profile: UserProfile, options?: RecommendOptions): Recommendation[];
  /**
   * @param movieId 源电影 ID。
   * @param limit 最多返回条数，非负整数。
   * @returns 按原邻居表顺序返回 ID；未知电影为空。时间 O(K)，空间 O(min(K, limit))。
   */
  similarTo(movieId: number, limit: number): number[];
  /**
   * @param profile 评分快照，目录外电影被忽略。
   * @returns 韩语类型偏好，按坐标降序；空画像各坐标为 0。
   * 时间 O(RD + G log G)，输出空间 O(G)，G 为类型数。
   */
  genreAffinity(profile: UserProfile): GenreAffinity[];
  /**
   * @param interactionCount 已评分数量，非负整数。
   * @returns t = min(n / N, 1) 对应的四项归一化权重；时间/空间 O(1)。
   */
  weightsFor(interactionCount: number): Weights;
}

/** Float32 评分输入视图，仅包含目录内电影。 */
export interface RatedInputs {
  /** 目录行下标；不是电影 ID。 */
  readonly indices: Float32Array;
  /** 与行下标逐项对应的评分。 */
  readonly values: Float32Array;
}

/**
 * 按目录行排列的四个分项缓冲区；所有权属于当前调用者。
 */
export type ScoreBuffers = Readonly<Record<ScorerName, Float32Array>>;
