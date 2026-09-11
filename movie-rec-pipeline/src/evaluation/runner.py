# src/evaluation/runner.py
"""四组配置的离线评估。

对比对象：

| 配置 | 打分方式 |
|------|---------|
| Popularity | 仅贝叶斯平均分，热度基线 |
| ItemCF | 仅物品协同过滤 |
| SVD | 仅隐语义模型 |
| Hybrid | 动态权重四路混合 + MMR 重排 |

每个用户的候选集为目录全集减去其训练期已交互的物品；推荐列表长度取
`k_values` 的最大值，各个 K 值的指标在同一份列表上截断计算。
"""

from __future__ import annotations

import logging
import time
from typing import Any, Mapping

import numpy as np
import pandas as pd

from ..models.bundle import ModelBundle
from ..models.hybrid import (
    CF,
    CONTENT,
    POPULARITY,
    SVD,
    ScoringContext,
    build_context,
    component_scores,
    dynamic_weights,
    hybrid_scores,
    mmr_rerank,
)
from .metrics import evaluate, item_popularity
from .protocol import Split

logger = logging.getLogger(__name__)

CONFIG_POPULARITY = "Popularity"
CONFIG_ITEM_CF = "ItemCF"
CONFIG_SVD = "SVD"
CONFIG_HYBRID = "Hybrid"
CONFIGURATIONS = (CONFIG_POPULARITY, CONFIG_ITEM_CF, CONFIG_SVD, CONFIG_HYBRID)

_SINGLE_SCORER = {
    CONFIG_POPULARITY: POPULARITY,
    CONFIG_ITEM_CF: CF,
    CONFIG_SVD: SVD,
}


def _user_histories(split: Split) -> dict[int, dict[int, float]]:
    """从训练集提取每个评估用户的评分历史。"""
    evaluated = set(split.test_relevant)
    subset = split.train[split.train["userId"].isin(evaluated)]
    histories: dict[int, dict[int, float]] = {}
    for user_id, group in subset.groupby("userId", sort=False):
        histories[int(user_id)] = dict(
            zip(group["movieId"].astype(int), group["rating"].astype(float))
        )
    for user_id in evaluated:
        histories.setdefault(int(user_id), {})
    return histories


def _ordered_histories(split: Split) -> dict[int, list[tuple[int, float]]]:
    """按时间戳升序提取每个评估用户的训练期评分序列。

    冷启动评估需要"用户最早的 N 次评分"，因此保留顺序而非只保留集合。
    """
    evaluated = set(split.test_relevant)
    subset = split.train[split.train["userId"].isin(evaluated)]
    ordered = subset.sort_values(["userId", "timestamp", "movieId"], kind="stable")
    histories: dict[int, list[tuple[int, float]]] = {
        int(user_id): list(
            zip(group["movieId"].astype(int), group["rating"].astype(float))
        )
        for user_id, group in ordered.groupby("userId", sort=False)
    }
    for user_id in evaluated:
        histories.setdefault(int(user_id), [])
    return histories


def _rank_single(
    scores: np.ndarray, excluded: np.ndarray, list_length: int
) -> np.ndarray:
    """先移除历史，再稳定排序；同分按目录顺序，与 App 端一致。"""
    eligible = np.flatnonzero(~np.isin(np.arange(scores.size), excluded))
    order = np.argsort(-scores[eligible], kind="stable")
    return eligible[order[:list_length]]


def generate_recommendations(
    configuration: str,
    context: ScoringContext,
    histories: Mapping[int, dict[int, float]],
    config: dict[str, Any],
    list_length: int,
) -> dict[int, list[int]]:
    """为一组配置生成全部评估用户的推荐列表。

    Parameters
    ----------
    configuration : str
        `CONFIGURATIONS` 中的一项。
    context : ScoringContext
        打分上下文。
    histories : mapping
        用户到其训练期评分的映射。
    config : dict
        `load_config()` 的返回值。
    list_length : int
        推荐列表长度上限；Hybrid 同时受配置的 MMR 候选池容量限制。

    Returns
    -------
    dict of int to list of int
        用户到推荐 `movieId` 列表的映射，按排名先后。
    """
    settings = config["recommender"]
    transition_n = int(settings["weight_transition_n"])
    mmr_lambda = float(settings["mmr_lambda"])
    pool_size = int(settings["mmr_pool_size"])

    recommendations: dict[int, list[int]] = {}
    started = time.time()
    for position, (user_id, ratings) in enumerate(histories.items(), start=1):
        components = component_scores(context, ratings)
        excluded = np.fromiter(
            (
                index
                for index in (
                    context.index_of[movie_id]
                    for movie_id in ratings
                    if 0 <= movie_id < context.index_of.size
                )
                if index >= 0
            ),
            dtype="int64",
        )

        if configuration in _SINGLE_SCORER:
            ranked = _rank_single(
                components[_SINGLE_SCORER[configuration]], excluded, list_length
            )
        else:
            weights = dynamic_weights(len(ratings), transition_n)
            combined = hybrid_scores(components, weights)
            pool = _rank_single(combined, excluded, pool_size)
            ranked = np.asarray(
                mmr_rerank(combined, pool, context.similarity, mmr_lambda, list_length),
                dtype="int64",
            )

        recommendations[int(user_id)] = [
            int(context.item_ids[index]) for index in ranked
        ]
        if position % 1000 == 0:
            logger.info(
                "%s 推荐进度 %d/%d（%.1fs）",
                configuration, position, len(histories), time.time() - started,
            )

    logger.info(
        "%s 推荐完成 %d 个用户，耗时 %.1fs",
        configuration, len(recommendations), time.time() - started,
    )
    return recommendations


def evaluate_cold_start(
    split: Split, bundle: ModelBundle, config: dict[str, Any]
) -> pd.DataFrame:
    """按可见历史长度评估各配置，量化冷启动阶段的表现。

    主评估里每个用户都带着完整训练期历史，全部落在"热用户"区间，测不出
    动态权重与内容/热度兜底的作用。这里把每个用户的历史截断到最早的 N 次评分
    （N 从 0 开始），直接对应新用户在 App 里滑完卡、评过几部片子时的状态。

    N = 0 时 ItemCF 与内容画像均为零；ItemCF 同分按目录顺序排列，SVD
    仍有训练集物品偏置，Hybrid 主要依赖热度。这里模拟缩短可见历史，
    训练模型仍使用完整训练切分，不能当作把评估用户完全移出训练的实验。

    Returns
    -------
    pandas.DataFrame
        列为 `configuration`、`history_size`、`ndcg`、`precision`、
        `coverage`、`novelty`、`evaluated_users`。
    """
    settings = config["evaluation"]
    k = int(settings["primary_k"])
    history_sizes = [int(value) for value in settings["cold_start_history_sizes"]]
    recommender = config["recommender"]
    transition_n = int(recommender["weight_transition_n"])
    mmr_lambda = float(recommender["mmr_lambda"])
    pool_size = int(recommender["mmr_pool_size"])

    context = build_context(
        item_cf=bundle.item_cf,
        svd=bundle.svd,
        popularity=bundle.popularity,
        content_vectors=bundle.content.vectors,
        neutral_rating=float(bundle.popularity.global_mean),
        cf_neutral_rating=float(config["item_cf"]["cf_neutral_rating"]),
    )
    ordered = _ordered_histories(split)
    counts = dict(
        zip(
            (int(value) for value in bundle.popularity.item_ids),
            (int(value) for value in bundle.popularity.interaction_counts),
        )
    )
    popularity_probability = item_popularity(counts, int(sum(counts.values())))

    rows = []
    for history_size in history_sizes:
        truncated = {
            user_id: dict(entries[:history_size])
            for user_id, entries in ordered.items()
        }
        for configuration in CONFIGURATIONS:
            recommendations: dict[int, list[int]] = {}
            for user_id, ratings in truncated.items():
                components = component_scores(context, ratings)
                excluded = np.fromiter(
                    (
                        index
                        for index in (
                            context.index_of[movie_id]
                            for movie_id in ratings
                            if 0 <= movie_id < context.index_of.size
                        )
                        if index >= 0
                    ),
                    dtype="int64",
                )
                if configuration in _SINGLE_SCORER:
                    ranked = _rank_single(
                        components[_SINGLE_SCORER[configuration]], excluded, k
                    )
                else:
                    weights = dynamic_weights(len(ratings), transition_n)
                    combined = hybrid_scores(components, weights)
                    pool = _rank_single(combined, excluded, pool_size)
                    ranked = np.asarray(
                        mmr_rerank(
                            combined, pool, context.similarity, mmr_lambda, k
                        ),
                        dtype="int64",
                    )
                recommendations[user_id] = [
                    int(context.item_ids[index]) for index in ranked
                ]

            result = evaluate(
                recommendations,
                split.test_relevant,
                k=k,
                catalog_size=int(bundle.item_ids.size),
                popularity=popularity_probability,
            )
            rows.append(
                {
                    "configuration": configuration,
                    "history_size": history_size,
                    **result.as_dict(),
                }
            )
            logger.info(
                "冷启动 n=%-3d %-11s NDCG@%d=%.4f  P@%d=%.4f  Cov=%.3f",
                history_size, configuration, k, result.ndcg, k,
                result.precision, result.coverage,
            )
    return pd.DataFrame(rows)


def sweep_mmr_lambda(
    split: Split, bundle: ModelBundle, config: dict[str, Any]
) -> pd.DataFrame:
    """扫描 MMR 的 λ，量化准确性与多样性的权衡。

    λ = 1.0 等价于不做重排（纯按混合分排序），越小越偏多样性。

    Returns
    -------
    pandas.DataFrame
        列为 `lambda`、`ndcg`、`precision`、`coverage`、`novelty`。
    """
    settings = config["evaluation"]
    k = int(settings["primary_k"])
    recommender = config["recommender"]
    transition_n = int(recommender["weight_transition_n"])
    pool_size = int(recommender["mmr_pool_size"])
    lambda_values = [float(value) for value in recommender["mmr_lambda_sweep"]]

    context = build_context(
        item_cf=bundle.item_cf,
        svd=bundle.svd,
        popularity=bundle.popularity,
        content_vectors=bundle.content.vectors,
        neutral_rating=float(bundle.popularity.global_mean),
        cf_neutral_rating=float(config["item_cf"]["cf_neutral_rating"]),
    )
    histories = _user_histories(split)
    counts = dict(
        zip(
            (int(value) for value in bundle.popularity.item_ids),
            (int(value) for value in bundle.popularity.interaction_counts),
        )
    )
    popularity_probability = item_popularity(counts, int(sum(counts.values())))

    # 混合分与候选池只与用户历史有关，与 λ 无关，先算一遍复用。
    cached: dict[int, tuple[np.ndarray, np.ndarray]] = {}
    for user_id, ratings in histories.items():
        components = component_scores(context, ratings)
        excluded = np.fromiter(
            (
                index
                for index in (
                    context.index_of[movie_id]
                    for movie_id in ratings
                    if 0 <= movie_id < context.index_of.size
                )
                if index >= 0
            ),
            dtype="int64",
        )
        combined = hybrid_scores(components, dynamic_weights(len(ratings), transition_n))
        cached[int(user_id)] = (combined, _rank_single(combined, excluded, pool_size))

    rows = []
    for mmr_lambda in lambda_values:
        recommendations = {
            user_id: [
                int(context.item_ids[index])
                for index in mmr_rerank(combined, pool, context.similarity, mmr_lambda, k)
            ]
            for user_id, (combined, pool) in cached.items()
        }
        result = evaluate(
            recommendations,
            split.test_relevant,
            k=k,
            catalog_size=int(bundle.item_ids.size),
            popularity=popularity_probability,
        )
        rows.append({"lambda": mmr_lambda, **result.as_dict()})
        logger.info(
            "λ=%.2f  NDCG@%d=%.4f  P@%d=%.4f  Cov=%.3f  Nov=%.2f",
            mmr_lambda, k, result.ndcg, k, result.precision,
            result.coverage, result.novelty,
        )
    return pd.DataFrame(rows)


def run_evaluation(
    split: Split, bundle: ModelBundle, config: dict[str, Any]
) -> pd.DataFrame:
    """跑完四组配置，返回按配置与 K 值展开的指标表。

    Returns
    -------
    pandas.DataFrame
        列为 `configuration`、`k`、`precision`、`recall`、`ndcg`、
        `coverage`、`novelty`、`evaluated_users`。
    """
    settings = config["evaluation"]
    k_values = [int(value) for value in settings["k_values"]]
    list_length = max(k_values)

    context = build_context(
        item_cf=bundle.item_cf,
        svd=bundle.svd,
        popularity=bundle.popularity,
        content_vectors=bundle.content.vectors,
        neutral_rating=float(bundle.popularity.global_mean),
        cf_neutral_rating=float(config["item_cf"]["cf_neutral_rating"]),
    )
    histories = _user_histories(split)
    counts = dict(
        zip(
            (int(value) for value in bundle.popularity.item_ids),
            (int(value) for value in bundle.popularity.interaction_counts),
        )
    )
    popularity_probability = item_popularity(counts, int(sum(counts.values())))

    rows = []
    for configuration in CONFIGURATIONS:
        recommendations = generate_recommendations(
            configuration, context, histories, config, list_length
        )
        for k in k_values:
            result = evaluate(
                recommendations,
                split.test_relevant,
                k=k,
                catalog_size=int(bundle.item_ids.size),
                popularity=popularity_probability,
            )
            rows.append({"configuration": configuration, **result.as_dict()})
            logger.info(
                "%-11s K=%-2d  P=%.4f  R=%.4f  NDCG=%.4f  Cov=%.3f  Nov=%.2f",
                configuration, k, result.precision, result.recall,
                result.ndcg, result.coverage, result.novelty,
            )
    return pd.DataFrame(rows)
