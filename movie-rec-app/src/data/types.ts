// src/data/types.ts

/** 电影元数据；海报由 posterMap 单独提供。 */
export interface Movie {
  /** MovieLens 电影 ID。 */
  readonly id: number;
  /** 韩语片名。 */
  readonly title: string;
  /** 原始片名。 */
  readonly originalTitle: string;
  /** 上映年份；未知时为 null。 */
  readonly year: number | null;
  /** 片长，单位为分钟；未知时为 null。 */
  readonly runtime: number | null;
  /** 韩语类型标签。 */
  readonly genres: readonly string[];
  /** 类型在 labels 中的下标。 */
  readonly genreIds: readonly number[];
  /** 韩语剧情简介。 */
  readonly overview: string;
  /** 导演名称；未知时为空数组。 */
  readonly directors: readonly string[];
  /** 演员名称；未知时为空数组。 */
  readonly cast: readonly string[];
  /** 数据集平均评分。 */
  readonly rating: number;
  /** 数据集评分人数。 */
  readonly ratingCount: number;
  /** 海报的 BlurHash 占位图编码。 */
  readonly blurhash: string;
  /** 海报宽度，单位为像素。 */
  readonly posterWidth: number;
  /** 海报高度，单位为像素。 */
  readonly posterHeight: number;
}

/** 内容向量中的半开区间 [start, stop)。 */
export interface Block {
  readonly start: number;
  readonly stop: number;
}

/** 内容特征分块，包括 genre、decade、people、text。 */
export type Blocks = Readonly<Record<string, Readonly<Block>>>;

/** 推荐算法的静态默认参数。 */
export interface RecommenderDefaults {
  /** 混合权重过渡所用的评分数量。 */
  readonly weightTransitionN: number;
  /** MMR 的相关性权重，范围为 [0, 1]。 */
  readonly mmrLambda: number;
  /** 进入 MMR 重排的候选数。 */
  readonly mmrPoolSize: number;
  /** 默认推荐条数。 */
  readonly topN: number;
  /** 隐式正反馈的评分阈值。 */
  readonly implicitThreshold: number;
  /** CF 累加评分残差的中性点。 */
  readonly cfNeutralRating: number;
}

/** 内容特征维度对应的可展示标签。 */
export interface CatalogLabels {
  readonly genresEn: readonly string[];
  readonly genresKo: readonly string[];
  readonly decades: readonly string[];
  readonly people: readonly string[];
}

/** 已解析目录；数值缓冲区为共享只读数据，调用方不得修改元素。 */
export interface Catalog {
  /** 电影顺序与 itemIds 一致。 */
  readonly movies: readonly Movie[];
  /** 升序排列的电影 ID。 */
  readonly itemIds: Int32Array;
  /** @param movieId 电影 ID。@returns 行下标，未登记时为 -1；时间 O(1)。 */
  readonly indexOf: (movieId: number) => number;
  /** 邻居 ID，按 row * topK + col 寻址，-1 为填充值。 */
  readonly neighborIds: Int32Array;
  /** 邻居相似度，按 row * topK + col 寻址。 */
  readonly neighborSims: Float32Array;
  readonly topK: number;
  /** 物品隐因子，按 row * nFactors + col 寻址。 */
  readonly itemFactors: Float32Array;
  readonly itemBias: Float32Array;
  readonly globalMean: number;
  readonly nFactors: number;
  /** 内容向量，按 row * contentDims + col 寻址。 */
  readonly contentVectors: Float32Array;
  readonly contentDims: number;
  readonly blocks: Blocks;
  readonly popularity: Float32Array;
  readonly labels: CatalogLabels;
  readonly defaults: RecommenderDefaults;
  readonly attribution: string;
  /** 首次成功加载和解析的耗时，单位为毫秒。 */
  readonly loadDurationMs: number;
}

/** JSON 中尚未展平的数值矩阵。 */
export type NumericRows = readonly (readonly number[])[];

/** 数值资源的公共行 ID。 */
export interface IndexedData {
  readonly itemIds: readonly number[];
}

/** neighbors.json 的静态结构。 */
export interface NeighborsData extends IndexedData {
  readonly neighborIds: NumericRows;
  readonly neighborSims: NumericRows;
}

/** svd_factors.json 的静态结构。 */
export interface SvdFactorsData extends IndexedData {
  readonly nFactors: number;
  readonly globalMean: number;
  readonly itemBias: readonly number[];
  readonly itemFactors: NumericRows;
}

/** content_vectors.json 的静态结构。 */
export interface ContentVectorsData extends IndexedData {
  readonly dims: number;
  readonly blocks: Blocks;
  readonly vectors: NumericRows;
}

/** stats.json 的静态结构。 */
export interface StatsData extends IndexedData {
  readonly popularity: readonly number[];
  readonly labels: CatalogLabels;
  readonly recommender: RecommenderDefaults;
  readonly attribution: string;
}

/** 单条用户评分输入。 */
export interface RatingInput {
  readonly movieId: number;
  readonly rating: number;
}

/** 演示评分支持 Map、[movieId, rating] 序列及评分对象序列。 */
export type DemoRatings =
  | ReadonlyMap<number, number>
  | readonly (readonly [number, number])[]
  | readonly RatingInput[];

/** SQLite 中持久化的完整用户快照。 */
export interface PersistedUserData {
  readonly ratings: ReadonlyMap<number, number>;
  readonly watchlist: ReadonlySet<number>;
  readonly blocked: ReadonlySet<number>;
  readonly onboardingDone: boolean;
}
