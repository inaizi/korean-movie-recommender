# src/evaluation/metrics.py
"""Top-N 推荐的离线指标。

准确性指标（Precision / Recall / NDCG）衡量推荐列表命中相关物品的能力；
多样性指标（Coverage / Novelty）衡量推荐结果是否只集中在少数热门物品上。
两类指标一起看才能判断 MMR 重排是否真的在准确性几乎不损失的前提下打开了长尾。

相关性为二值：测试期评分不低于阈值的物品记为相关。
"""

from __future__ import annotations

import logging
from dataclasses import asdict, dataclass
from typing import Mapping, Sequence

import numpy as np

logger = logging.getLogger(__name__)

Recommendations = Mapping[int, Sequence[int]]
GroundTruth = Mapping[int, frozenset[int]]


@dataclass(frozen=True)
class MetricResult:
    """一组配置在某个 K 值下的全部指标。"""

    k: int
    precision: float
    recall: float
    ndcg: float
    coverage: float
    novelty: float
    evaluated_users: int

    def as_dict(self) -> dict[str, float | int]:
        return asdict(self)


def _dcg(hits: np.ndarray) -> float:
    """二值相关性的折损累积增益。"""
    if hits.size == 0:
        return 0.0
    discounts = 1.0 / np.log2(np.arange(2, hits.size + 2))
    return float(np.sum(hits * discounts))


def _ideal_dcg(relevant_count: int, k: int) -> float:
    """理想排序下的 DCG，即前 min(relevant_count, k) 位全部命中。"""
    ideal_hits = np.ones(min(relevant_count, k), dtype="float64")
    return _dcg(ideal_hits)


def item_popularity(
    interaction_counts: Mapping[int, int], total_interactions: int
) -> dict[int, float]:
    """物品被交互的概率，用于 Novelty 计算。

    Parameters
    ----------
    interaction_counts : mapping of int to int
        每个物品在训练集中的交互次数。
    total_interactions : int
        训练集交互总数。

    Returns
    -------
    dict of int to float
        物品到交互概率的映射，概率下限取 `1 / total_interactions` 以避免取对数时溢出。
    """
    floor = 1.0 / max(1, total_interactions)
    return {
        item_id: max(floor, count / max(1, total_interactions))
        for item_id, count in interaction_counts.items()
    }


def evaluate(
    recommendations: Recommendations,
    ground_truth: GroundTruth,
    *,
    k: int,
    catalog_size: int,
    popularity: Mapping[int, float],
) -> MetricResult:
    """计算 Top-K 推荐的准确性与多样性指标。

    Parameters
    ----------
    recommendations : mapping of int to sequence of int
        每个用户的推荐列表，按分数降序；允许不足 `k` 或为空。
    ground_truth : mapping of int to frozenset of int
        每个用户在测试期的相关物品。
    k : int
        截断位置。
    catalog_size : int
        物品全集规模，用于 Coverage 分母。
    popularity : mapping of int to float
        物品交互概率，用于 Novelty。

    Returns
    -------
    MetricResult
        各项指标在评估用户上的平均值。

    Notes
    -----
    Novelty 取 `-log2(p)` 的平均值，单位为比特：值越大表示推荐的物品越冷门。
    Coverage 统计所有用户推荐列表并集占物品全集的比例。
    准确性按 ground_truth 的固定用户集合平均，空推荐计零；Novelty 仅对
    有推荐的用户平均，全为空时取零，不把空列表误当作低新颖度影片。
    """
    precisions: list[float] = []
    recalls: list[float] = []
    ndcgs: list[float] = []
    novelties: list[float] = []
    covered: set[int] = set()
    floor = min(popularity.values()) if popularity else 1.0

    for user_id, relevant in ground_truth.items():
        ranked = list(recommendations.get(user_id, ()))[:k]
        covered.update(ranked)
        hits = np.fromiter(
            (1.0 if item_id in relevant else 0.0 for item_id in ranked),
            dtype="float64",
            count=len(ranked),
        )
        hit_count = float(hits.sum())
        precisions.append(hit_count / k)
        recalls.append(hit_count / len(relevant) if relevant else 0.0)
        ideal = _ideal_dcg(len(relevant), k)
        ndcgs.append(_dcg(hits) / ideal if ideal > 0 else 0.0)
        if ranked:
            novelties.append(
                float(
                    np.mean(
                        [-np.log2(popularity.get(item_id, floor)) for item_id in ranked]
                    )
                )
            )

    evaluated = len(precisions)
    if evaluated == 0:
        raise ValueError("ground_truth 没有评估用户，无法计算指标")

    return MetricResult(
        k=k,
        precision=float(np.mean(precisions)),
        recall=float(np.mean(recalls)),
        ndcg=float(np.mean(ndcgs)),
        coverage=len(covered) / max(1, catalog_size),
        novelty=float(np.mean(novelties)) if novelties else 0.0,
        evaluated_users=evaluated,
    )
