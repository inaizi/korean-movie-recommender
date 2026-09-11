# src/models/popularity.py
"""训练集上的贝叶斯热度基线与冷启动评分。

score_i = (v_i / (v_i + m)) * R_i + (m / (v_i + m)) * C。
v_i 为训练评分数，R_i 为训练均分，C 为训练集全局均分。
m 是训练集中有评分物品的评分数分位数，分位点由配置给出。
等价计算式为 score_i = C + sum(r_ui - C) / (v_i + m)。
目录中没有训练评分的物品取 C；本模块只统计传入的 train。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from time import perf_counter
from typing import Any

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PopularityModel:
    """按目录 movieId 升序对齐的贝叶斯热度模型。

    Attributes
    ----------
    item_ids : numpy.ndarray
        形状 (n_items,) 的 int32 物品 ID，严格升序。
    scores : numpy.ndarray
        形状 (n_items,) 的 float32 贝叶斯平均分。
    interaction_counts : numpy.ndarray
        形状 (n_items,) 的 int64 训练评分数。
    global_mean : float
        训练集全局均分 C。
    prior_strength : float
        训练物品评分数的指定分位数 m。
    """

    item_ids: np.ndarray
    scores: np.ndarray
    interaction_counts: np.ndarray
    global_mean: float
    prior_strength: float


def _training_statistics(
    train: pd.DataFrame, item_ids: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, float]:
    """校验训练数据，返回目录、训练计数、中心化评分和与全局均分。"""
    required = {"userId", "movieId", "rating"}
    if not required.issubset(train.columns) or train.empty:
        raise ValueError("train 必须非空且包含 userId、movieId、rating 列")
    if train[list(required)].isna().any().any():
        raise ValueError("训练数据的用户、物品和评分不能缺失")
    catalog = np.asarray(item_ids)
    if catalog.ndim != 1 or catalog.size == 0:
        raise ValueError("item_ids 必须为非空一维目录")
    bounds = np.iinfo(np.int32)
    if not np.issubdtype(catalog.dtype, np.integer) or (
        np.any(catalog < bounds.min) or np.any(catalog > bounds.max)
    ):
        raise ValueError("item_ids 必须为 int32 范围内的整数")
    if np.any(catalog[1:] <= catalog[:-1]):
        raise ValueError("item_ids 必须严格升序且不重复")
    if not train["movieId"].isin(catalog).all():
        raise ValueError("train 包含目录以外的 movieId")
    ratings = train["rating"].to_numpy(dtype=np.float32)
    if not np.isfinite(ratings).all():
        raise ValueError("训练评分必须为有限数值")
    global_mean = float(ratings.mean(dtype=np.float64))
    item_indices = np.searchsorted(catalog, train["movieId"].to_numpy())
    interaction_counts = np.bincount(item_indices, minlength=catalog.size).astype(
        np.int64
    )
    centered_sums = np.bincount(
        item_indices, weights=ratings - np.float32(global_mean),
        minlength=catalog.size,
    ).astype(np.float32)
    return catalog.astype(np.int32, copy=True), interaction_counts, centered_sums, global_mean


def fit_popularity(
    train: pd.DataFrame, item_ids: np.ndarray, config: dict[str, Any]
) -> PopularityModel:
    """统计训练集热度。

    Parameters
    ----------
    train : pandas.DataFrame
        非空训练切分，包含 userId、movieId、rating 列，物品均在目录内。
    item_ids : numpy.ndarray
        严格升序的目录物品 ID，输出存储为 int32。
    config : dict[str, Any]
        popularity.prior_strength_quantile 给出 [0, 1] 内的分位点。

    Returns
    -------
    PopularityModel
        与目录顺序一致的贝叶斯平均分、训练计数及全局统计量。

    Notes
    -----
    prior_strength 只在训练集中有评分的物品计数上取分位数。
    无训练评分的目录物品计数为零，得分为 global_mean。
    """
    started = perf_counter()
    quantile = float(config["popularity"]["prior_strength_quantile"])
    if not np.isfinite(quantile) or not 0 <= quantile <= 1:
        raise ValueError("prior_strength_quantile 必须是 [0, 1] 内的有限数值")
    item_ids, interaction_counts, centered_sums, global_mean = _training_statistics(
        train, item_ids
    )
    prior_strength = float(np.quantile(interaction_counts[interaction_counts > 0], quantile))
    denominator = interaction_counts.astype(np.float32) + np.float32(prior_strength)
    scores = (np.float32(global_mean) + centered_sums / denominator).astype(np.float32)
    logger.info(
        "热度统计：%d 个物品，%d 条训练评分，先验强度 %.3f，全局均分 %.3f，耗时 %.3f 秒",
        item_ids.size, len(train), prior_strength, global_mean, perf_counter() - started,
    )
    return PopularityModel(item_ids, scores, interaction_counts, global_mean, prior_strength)


def normalised_scores(model: PopularityModel) -> np.ndarray:
    """把贝叶斯平均分 min-max 归一化到 [0, 1]。

    Parameters
    ----------
    model : PopularityModel
        已拟合的热度模型。

    Returns
    -------
    numpy.ndarray
        形状 (n_items,) 的 float32 归一化评分，与 model.item_ids 对齐。

    Notes
    -----
    所有得分相同时返回全零；空目录返回空数组。原模型数组保持不变。
    """
    if model.scores.size == 0:
        return np.empty(0, dtype=np.float32)
    minimum = model.scores.min()
    span = model.scores.max() - minimum
    if span == 0:
        return np.zeros(model.scores.shape, dtype=np.float32)
    return ((model.scores - minimum) / span).astype(np.float32)
