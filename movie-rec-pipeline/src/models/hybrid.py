# src/models/hybrid.py
"""混合打分、动态权重与 MMR 重排。

本模块是在线推荐引擎的 Python 参照实现。App 端的 TypeScript 版本必须与这里
逐式对应——离线评估报出的指标才代表用户在设备上真正看到的推荐效果。

打分：

    score(i) = α·CF(i) + β·SVD(i) + γ·Content(i) + δ·Pop(i)

    CF(i)      = Σ_{j ∈ rated ∩ neighbors(i)} sim(i,j)·(r_j - c)   （c 为 CF 中性点）
    SVD(i)     = μ + b_i + p_u · Q[i]
    Content(i) = cos(contentProfile, contentVec[i])
    Pop(i)     = 归一化贝叶斯平均分

四个分项各自 min-max 归一化到 [0,1] 后再加权。

动态权重（n 为用户已评分数，t = min(n / N, 1)）：

    α = 0.40·t
    β = 0.25·t
    γ = 0.20·t + 0.05
    δ = 0.60·(1-t) + 0.05

四项权重都随 t 单调变化：评分越多，协同过滤、隐因子与内容画像的权重越高，
热度兜底的权重越低。内容权重随 t **递增**——一两条评分构造出的画像是噪声，
画像质量随评分数增长。不同历史长度的实测表现见 `results/cold_start.csv`。

四个权重最后除以其和归一化到 1，使 MMR 中 `λ·score` 与冗余项的量级不随
用户冷热漂移，「내 취향」页展示的权重占比也直接可读。归一化是等比缩放，
不改变同一用户内部的排序。

MMR 重排：

    MMR(i) = λ·score(i) - (1-λ)·max_{j ∈ selected} sim(i,j)

`ScoringContext` 在启动时构建一次，之后每次推荐复用；App 端同样是启动时把静态
资源解析进 `Float32Array`，此后每次评分只做向量运算。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Mapping

import numpy as np

from .item_cf import ItemCFModel
from .popularity import PopularityModel
from .svd import SvdModel, fold_in, score_items

logger = logging.getLogger(__name__)

_EPSILON = 1e-9

CF = "cf"
SVD = "svd"
CONTENT = "content"
POPULARITY = "popularity"
SCORER_NAMES = (CF, SVD, CONTENT, POPULARITY)


@dataclass(frozen=True)
class Weights:
    """四个打分器的混合权重。"""

    cf: float
    svd: float
    content: float
    popularity: float

    def as_array(self) -> np.ndarray:
        return np.array(
            [self.cf, self.svd, self.content, self.popularity], dtype="float32"
        )


@dataclass(frozen=True)
class ScoringContext:
    """一次性构建的打分上下文。

    Attributes
    ----------
    item_ids : numpy.ndarray
        物品全集，升序。
    index_of : numpy.ndarray
        `movieId` 到行下标的稠密查表，未登记处为 -1。
    similarity : numpy.ndarray
        `(n_items, n_items)` 相似度矩阵，由 Top-K 邻居表展开。
    """

    item_cf: ItemCFModel
    svd: SvdModel
    popularity: PopularityModel
    content_vectors: np.ndarray
    item_ids: np.ndarray
    index_of: np.ndarray
    similarity: np.ndarray
    neutral_rating: float
    cf_neutral_rating: float


def build_context(
    item_cf: ItemCFModel,
    svd: SvdModel,
    popularity: PopularityModel,
    content_vectors: np.ndarray,
    neutral_rating: float,
    cf_neutral_rating: float,
) -> ScoringContext:
    """构建打分上下文。"""
    item_ids = item_cf.item_ids
    index_of = np.full(int(item_ids.max()) + 1, -1, dtype="int64")
    index_of[item_ids] = np.arange(item_ids.size, dtype="int64")
    return ScoringContext(
        item_cf=item_cf,
        svd=svd,
        popularity=popularity,
        content_vectors=content_vectors,
        item_ids=item_ids,
        index_of=index_of,
        similarity=_dense_similarity(item_cf, index_of),
        neutral_rating=neutral_rating,
        cf_neutral_rating=cf_neutral_rating,
    )


def _dense_similarity(model: ItemCFModel, index_of: np.ndarray) -> np.ndarray:
    """把 Top-K 邻居表展开成稠密相似度矩阵，邻居表外的物品对为 0。"""
    size = model.item_ids.size
    similarity = np.zeros((size, size), dtype="float32")
    for index in range(size):
        neighbor_ids = model.neighbor_ids[index]
        valid = neighbor_ids >= 0
        if not np.any(valid):
            continue
        targets = index_of[neighbor_ids[valid]]
        known = targets >= 0
        similarity[index, targets[known]] = model.neighbor_sims[index][valid][known]
    np.fill_diagonal(similarity, 0.0)
    return np.maximum(similarity, similarity.T)


def dynamic_weights(interaction_count: int, transition_n: int) -> Weights:
    """按用户已评分数计算混合权重。

    Parameters
    ----------
    interaction_count : int
        用户已评分的物品数。
    transition_n : int
        权重完成过渡所需的评分数。

    Returns
    -------
    Weights
        四个分项的权重，和为 1。
    """
    progress = min(interaction_count / max(1, transition_n), 1.0)
    raw = (
        0.40 * progress,
        0.25 * progress,
        0.20 * progress + 0.05,
        0.60 * (1.0 - progress) + 0.05,
    )
    total = sum(raw)
    return Weights(*(value / total for value in raw))


def min_max(values: np.ndarray) -> np.ndarray:
    """把分数线性映射到 [0, 1]；全部相等时返回全零。"""
    low = float(values.min())
    high = float(values.max())
    if high - low < _EPSILON:
        return np.zeros_like(values, dtype="float32")
    return ((values - low) / (high - low)).astype("float32")


def _rated_indices(
    context: ScoringContext, user_ratings: Mapping[int, float]
) -> tuple[np.ndarray, np.ndarray]:
    """把用户评分映射为 (行下标数组, 评分数组)，丢弃目录外的物品。"""
    if not user_ratings:
        return np.empty(0, dtype="int64"), np.empty(0, dtype="float32")
    ids = np.fromiter(user_ratings.keys(), dtype="int64", count=len(user_ratings))
    values = np.fromiter(user_ratings.values(), dtype="float32", count=len(user_ratings))
    within = (ids >= 0) & (ids < context.index_of.size)
    indices = np.full(ids.size, -1, dtype="int64")
    indices[within] = context.index_of[ids[within]]
    known = indices >= 0
    return indices[known], values[known]


def collaborative_scores(
    context: ScoringContext, indices: np.ndarray, ratings: np.ndarray
) -> np.ndarray:
    """ItemCF 打分，复杂度 `O(|rated| · top_k)`，与物品总数无关。

    Notes
    -----
    分数是相似度的**加权累加**，不除以 `Σ|sim|`。带分母的形式是评分预测公式，
    用于 Top-N 排序时会把"用户有多少个已评分物品与该片相似"这一信号除掉——
    只与一部片子相似的和与三十部都相似的可能得到相同预测评分，因此排序用累加式。

    权重取 `rating - cf_neutral_rating`：评分高于中性点的物品把邻居推高，
    低于的压低。中性点取 `implicit_threshold` 下方半档。
    """
    scores = np.zeros(context.item_ids.size, dtype="float32")
    if indices.size == 0:
        return scores

    for index, rating in zip(indices, ratings):
        neighbor_ids = context.item_cf.neighbor_ids[index]
        valid = neighbor_ids >= 0
        if not np.any(valid):
            continue
        targets = context.index_of[neighbor_ids[valid]]
        sims = context.item_cf.neighbor_sims[index][valid]
        known = targets >= 0
        np.add.at(
            scores, targets[known], sims[known] * (rating - context.cf_neutral_rating)
        )

    return scores.astype("float32")


def content_profile(
    context: ScoringContext, indices: np.ndarray, ratings: np.ndarray
) -> np.ndarray:
    """由已评分物品加权求和得到内容偏好向量，L2 归一化后返回。"""
    dims = context.content_vectors.shape[1]
    if indices.size == 0:
        return np.zeros(dims, dtype="float32")
    weights = (ratings - context.neutral_rating).astype("float32")
    profile = weights @ context.content_vectors[indices]
    norm = float(np.linalg.norm(profile))
    return (profile / norm).astype("float32") if norm > _EPSILON else profile.astype("float32")


def component_scores(
    context: ScoringContext, user_ratings: Mapping[int, float]
) -> dict[str, np.ndarray]:
    """四个打分器各自归一化后的分数。"""
    indices, ratings = _rated_indices(context, user_ratings)
    rating_map = {
        int(context.item_ids[index]): float(rating)
        for index, rating in zip(indices, ratings)
    }
    profile = content_profile(context, indices, ratings)
    return {
        CF: min_max(collaborative_scores(context, indices, ratings)),
        SVD: min_max(score_items(context.svd, fold_in(context.svd, rating_map))),
        CONTENT: min_max((context.content_vectors @ profile).astype("float32")),
        POPULARITY: min_max(context.popularity.scores.astype("float32")),
    }


def hybrid_scores(
    components: Mapping[str, np.ndarray], weights: Weights
) -> np.ndarray:
    """四路分数的加权合成。"""
    return (
        weights.cf * components[CF]
        + weights.svd * components[SVD]
        + weights.content * components[CONTENT]
        + weights.popularity * components[POPULARITY]
    ).astype("float32")


def mmr_rerank(
    scores: np.ndarray,
    candidates: np.ndarray,
    similarity: np.ndarray,
    lambda_: float,
    top_n: int,
) -> list[int]:
    """MMR 贪心重排。

    每一步在剩余候选上一次性算出冗余度并取最大 MMR 值。

    Parameters
    ----------
    scores : numpy.ndarray
        归一化后的混合分，按物品下标索引。
    candidates : numpy.ndarray
        候选物品下标，按分数降序。
    similarity : numpy.ndarray
        物品间相似度矩阵。
    lambda_ : float
        相关性与多样性的权衡系数，越大越偏相关性。
    top_n : int
        返回长度。

    Returns
    -------
    list of int
        重排后的物品下标。
    """
    remaining = np.asarray(candidates, dtype="int64").copy()
    selected: list[int] = []
    redundancy = np.zeros(remaining.size, dtype="float32")

    while remaining.size and len(selected) < top_n:
        value = lambda_ * scores[remaining] - (1.0 - lambda_) * redundancy
        best = int(np.argmax(value))
        chosen = int(remaining[best])
        selected.append(chosen)
        remaining = np.delete(remaining, best)
        redundancy = np.delete(redundancy, best)
        if remaining.size:
            redundancy = np.maximum(redundancy, similarity[chosen, remaining])
    return selected


def attribute(
    components: Mapping[str, np.ndarray], weights: Weights, index: int
) -> str:
    """找出对某个物品得分贡献最大的分项名称。"""
    weight_map = {
        CF: weights.cf,
        SVD: weights.svd,
        CONTENT: weights.content,
        POPULARITY: weights.popularity,
    }
    return max(
        SCORER_NAMES, key=lambda name: weight_map[name] * float(components[name][index])
    )
