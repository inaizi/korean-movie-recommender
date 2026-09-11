# src/models/svd.py
"""物品偏置中心化后的稀疏截断 SVD 与设备端 fold-in 推理。

mu = mean(r_ui)，b_i = sum(r_ui - mu) / (count_i + bias_shrinkage)。
E[u, i] = r_ui - mu - b_i，未评分位置为零。
E 约等于 U Sigma V.T，物品隐向量 Q = V sqrt(Sigma)，奇异值降序排列。
p_u = sum((r_ui - mu - b_i) * Q[i]) / max(1, rated_count)。
score(u, i) = mu + b_i + p_u @ Q[i]；模型仅保留物品侧参数。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from numbers import Integral
from time import perf_counter
from typing import Any, Mapping

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from scipy.sparse.linalg import svds

from .popularity import _training_statistics

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SvdModel:
    """物品侧 SVD 参数，所有浮点数组以 float32 存储。

    item_ids 为严格升序的 int32 目录；item_factors 为 (n_items, k) 的 Q，
    item_bias 为 (n_items,) 的 b_i，global_mean 为 mu，n_factors 为 k。
    """

    item_ids: np.ndarray
    item_factors: np.ndarray
    item_bias: np.ndarray
    global_mean: float
    n_factors: int

    def index_of(self, movie_id: int) -> int:
        """把 movieId 映射为目录行下标。

        Parameters
        ----------
        movie_id : int
            待查找的物品 ID。

        Returns
        -------
        int
            model.item_ids 中的行下标。

        Notes
        -----
        目录采用二分查找；不存在的 movieId 抛出 KeyError。
        """
        index = int(np.searchsorted(self.item_ids, movie_id))
        if index == self.item_ids.size or self.item_ids[index] != movie_id:
            raise KeyError(movie_id)
        return index


def _svd_settings(config: dict[str, Any], rank_limit: int) -> tuple[int, int, float]:
    """读取并校验截断维数、随机种子与物品偏置收缩强度。"""
    settings = config["svd"]
    n_factors = settings["n_factors"]
    random_state = settings["random_state"]
    bias_shrinkage = float(settings["bias_shrinkage"])
    if isinstance(n_factors, bool) or not isinstance(n_factors, Integral) or not (
        0 < n_factors < rank_limit
    ):
        raise ValueError(f"n_factors 必须为正整数且小于 min(n_users, n_items)={rank_limit}")
    if isinstance(random_state, bool) or not isinstance(random_state, Integral) or not (
        0 <= random_state <= np.iinfo(np.uint32).max
    ):
        raise ValueError("random_state 必须为 uint32 范围内的整数")
    if not np.isfinite(bias_shrinkage) or bias_shrinkage < 0:
        raise ValueError("bias_shrinkage 必须为非负有限数值")
    return int(n_factors), int(random_state), bias_shrinkage


def _decompose(
    residual_matrix: csr_matrix, n_factors: int, random_state: int
) -> tuple[np.ndarray, float]:
    """分解 float32 稀疏残差，返回降序物品因子与解释方差比。"""
    if not np.any(residual_matrix.data):
        return np.zeros((residual_matrix.shape[1], n_factors), dtype=np.float32), 0.0
    _, singular_values, vt = svds(
        residual_matrix, k=n_factors, rng=random_state,
        return_singular_vectors="vh",
    )
    order = np.argsort(singular_values)[::-1]
    singular_values = singular_values[order].astype(np.float32)
    item_vectors = vt[order].T.astype(np.float32)
    item_factors = (item_vectors * np.sqrt(singular_values)).astype(np.float32)
    column_means = np.asarray(residual_matrix.mean(axis=0)).ravel()
    projected_means = column_means @ item_vectors
    total_variance = float(
        np.square(residual_matrix.data).sum(dtype=np.float64) / residual_matrix.shape[0]
        - np.square(column_means).sum(dtype=np.float64)
    )
    explained_variance = float(
        np.square(singular_values).sum(dtype=np.float64) / residual_matrix.shape[0]
        - np.square(projected_means).sum(dtype=np.float64)
    )
    variance_ratio = (
        float(np.clip(explained_variance / total_variance, 0, 1))
        if total_variance > 0 else 0.0
    )
    return item_factors, variance_ratio


def fit_svd(
    train: pd.DataFrame, item_ids: np.ndarray, config: dict[str, Any]
) -> SvdModel:
    """训练截断 SVD。

    Parameters
    ----------
    train : pandas.DataFrame
        非空训练切分，包含 userId、movieId、rating 列，用户物品对不重复。
    item_ids : numpy.ndarray
        严格升序的目录物品 ID，输出存储为 int32。
    config : dict[str, Any]
        svd 段中的 n_factors、random_state 与 bias_shrinkage。

    Returns
    -------
    SvdModel
        物品隐向量 Q、收缩偏置与训练集全局均分。

    Notes
    -----
    n_factors 必须小于用户数和目录大小。无训练评分的物品偏置为零。
    解释方差比按残差矩阵各列中心化后的方差计算；零残差返回全零因子。
    """
    started = perf_counter()
    item_ids, interaction_counts, centered_sums, global_mean = _training_statistics(train, item_ids)
    if train.duplicated(["userId", "movieId"]).any():
        raise ValueError("train 中的 userId、movieId 对不能重复")
    user_indices, users = pd.factorize(train["userId"], sort=True)
    n_factors, random_state, bias_shrinkage = _svd_settings(config, min(len(users), item_ids.size))
    denominator = interaction_counts.astype(np.float32) + np.float32(bias_shrinkage)
    item_bias = (centered_sums / np.where(denominator > 0, denominator, 1)).astype(np.float32)
    item_indices = np.searchsorted(item_ids, train["movieId"].to_numpy())
    residuals = (
        train["rating"].to_numpy(dtype=np.float32)
        - np.float32(global_mean) - item_bias[item_indices]
    )
    residual_matrix = csr_matrix(
        (residuals, (user_indices, item_indices)),
        shape=(len(users), item_ids.size), dtype=np.float32,
    )
    logger.info(
        "SVD 训练：%d 个用户，%d 个物品，%d 条评分，%d 个因子",
        len(users), item_ids.size, len(train), n_factors,
    )
    item_factors, variance_ratio = _decompose(residual_matrix, n_factors, random_state)
    logger.info("SVD 完成：解释方差比 %.6f，耗时 %.3f 秒", variance_ratio, perf_counter() - started)
    return SvdModel(item_ids, item_factors, item_bias, global_mean, n_factors)


def fold_in(model: SvdModel, user_ratings: Mapping[int, float]) -> np.ndarray:
    """由用户已评分物品折叠出用户隐向量。

    Parameters
    ----------
    model : SvdModel
        已拟合的物品侧 SVD 模型。
    user_ratings : Mapping[int, float]
        movieId 到有限评分的映射。

    Returns
    -------
    numpy.ndarray
        形状 (k,) 的 float32 用户隐向量。

    Notes
    -----
    目录外物品被忽略，分母仅统计目录内评分数；无有效物品时返回全零。
    折叠公式为 sum((r_ui - global_mean - item_bias[i]) * Q[i]) / max(1, count)。
    """
    indexed = (
        (int(np.searchsorted(model.item_ids, movie_id)), movie_id, rating)
        for movie_id, rating in user_ratings.items()
    )
    rated = [
        (index, rating) for index, movie_id, rating in indexed
        if index < model.item_ids.size and model.item_ids[index] == movie_id
    ]
    if not rated:
        return np.zeros(model.n_factors, dtype=np.float32)
    indices = np.fromiter((index for index, _ in rated), dtype=np.intp)
    ratings = np.fromiter((rating for _, rating in rated), dtype=np.float32)
    if not np.isfinite(ratings).all():
        raise ValueError("用户评分必须为有限数值")
    residuals = ratings - np.float32(model.global_mean) - model.item_bias[indices]
    return ((residuals @ model.item_factors[indices]) / max(1, len(rated))).astype(np.float32)


def score_items(model: SvdModel, user_factors: np.ndarray) -> np.ndarray:
    """对全部物品打分。

    Parameters
    ----------
    model : SvdModel
        已拟合的物品侧 SVD 模型。
    user_factors : numpy.ndarray
        形状 (k,) 的用户隐向量，通常由 fold_in 返回。

    Returns
    -------
    numpy.ndarray
        形状 (n_items,) 的 float32 评分，顺序与 model.item_ids 对齐。

    Notes
    -----
    score = global_mean + item_bias + Q @ user_factors，不裁剪评分或过滤已评分项。
    """
    factors = np.asarray(user_factors, dtype=np.float32)
    if factors.shape != (model.n_factors,) or not np.isfinite(factors).all():
        raise ValueError("user_factors 必须是形状 (n_factors,) 的有限数值向量")
    return (
        np.float32(model.global_mean) + model.item_bias + model.item_factors @ factors
    ).astype(np.float32)
