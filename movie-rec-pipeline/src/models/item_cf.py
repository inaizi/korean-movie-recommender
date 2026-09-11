# src/models/item_cf.py
"""IUF 加权余弦相似度的物品协同过滤。

目录内评分不低于 implicit_threshold 的用户–物品关系记为二值正反馈。
N(u) 为用户 u 的正反馈物品集合，N(i) 为物品 i 的正反馈用户集合：

    w_u = 1 / log(1 + |N(u)|)
    C[i, j] = sum(w_u for u in N(i) intersect N(j))
    sim(i, j) = C[i, j] / sqrt(|N(i)| * |N(j)|)

二值稀疏矩阵 B 和按行加权的稀疏矩阵 R 分别表示正反馈与 IUF 贡献。
C = R.T @ B，原始共现次数 C0 = B.T @ B。低于 min_cooccurrence
的物品对及对角线相似度置零，每个物品保留 top_k_neighbors 个正相似邻居。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from numbers import Integral, Real
from time import perf_counter
from typing import Any

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix

logger = logging.getLogger(__name__)

_PADDING_ID = -1
_REQUIRED_COLUMNS = ("userId", "movieId", "rating")


@dataclass(frozen=True)
class ItemCFModel:
    """按 movieId 升序存储的 Top-K 邻居表。

    Attributes
    ----------
    item_ids : numpy.ndarray
        形状为 (n_items,) 的 int32 目录 ID，严格升序。
    neighbor_ids : numpy.ndarray
        形状为 (n_items, top_k) 的 int32 邻居 movieId，填充位为 -1。
    neighbor_sims : numpy.ndarray
        同形状的 float32 相似度，按行降序排列，填充位为 0.0。
    """

    item_ids: np.ndarray
    neighbor_ids: np.ndarray
    neighbor_sims: np.ndarray

    def neighbors_of(self, movie_id: int) -> list[tuple[int, float]]:
        """查询影片的邻居及相似度。

        Parameters
        ----------
        movie_id : int
            影片的真实 movieId。

        Returns
        -------
        list of tuple of (int, float)
            按相似度降序排列的邻居，已剔除填充位。

        Notes
        -----
        目录外影片及无有效邻居的影片返回空列表。
        """
        index = int(np.searchsorted(self.item_ids, movie_id))
        if index == self.item_ids.size or self.item_ids[index] != movie_id:
            return []
        valid = self.neighbor_ids[index] != _PADDING_ID
        return list(zip(
            self.neighbor_ids[index, valid].tolist(),
            self.neighbor_sims[index, valid].tolist(),
        ))


def _validate_inputs(
    train: pd.DataFrame, item_ids: np.ndarray, config: dict[str, Any]
) -> tuple[float, int, int]:
    """校验交互表、目录 ID 及 ItemCF 超参。"""
    if not isinstance(train, pd.DataFrame):
        raise TypeError("train 必须为 pandas.DataFrame")
    missing = set(_REQUIRED_COLUMNS).difference(train.columns)
    if missing or not train.columns.is_unique:
        raise ValueError(f"train 缺少必需列或含重复列名: {sorted(missing)}")
    for column in _REQUIRED_COLUMNS:
        if train.empty:
            continue
        values = train[column]
        if not pd.api.types.is_numeric_dtype(values.dtype):
            raise TypeError(f"train.{column} 必须为数值列")
        if pd.api.types.is_complex_dtype(values.dtype):
            raise TypeError(f"train.{column} 必须为实数列")
        if values.isna().any() or not np.isfinite(values).all():
            raise ValueError(f"train.{column} 不能包含缺失值或无穷值")
    if not isinstance(item_ids, np.ndarray) or item_ids.ndim != 1:
        raise ValueError("item_ids 必须为一维 numpy.ndarray")
    if item_ids.dtype != np.dtype("int32"):
        raise TypeError("item_ids 必须为 int32")
    if np.any(item_ids[1:] <= item_ids[:-1]):
        raise ValueError("item_ids 必须严格升序且不重复")
    if np.any(item_ids == _PADDING_ID):
        raise ValueError("item_ids 不能包含填充 ID -1")

    settings = config["item_cf"]
    threshold = settings["implicit_threshold"]
    top_k = settings["top_k_neighbors"]
    min_cooccurrence = settings["min_cooccurrence"]
    if isinstance(threshold, bool) or not isinstance(threshold, Real):
        raise TypeError("implicit_threshold 必须为实数")
    if not np.isfinite(threshold):
        raise ValueError("implicit_threshold 必须为有限实数")
    for name, value in (("top_k_neighbors", top_k),
                        ("min_cooccurrence", min_cooccurrence)):
        if isinstance(value, bool) or not isinstance(value, Integral):
            raise TypeError(f"{name} 必须为整数")
        if value < 0:
            raise ValueError(f"{name} 不能为负数")
    return float(threshold), int(top_k), int(min_cooccurrence)


def _binary_feedback(
    train: pd.DataFrame, item_ids: np.ndarray, threshold: float
) -> csr_matrix:
    """构造目录内正反馈的 users × items 二值 CSR 矩阵。"""
    positive = train.loc[
        train["movieId"].isin(item_ids) & (train["rating"] >= threshold),
        ["userId", "movieId"],
    ]
    user_indices, users = pd.factorize(positive["userId"], sort=False)
    item_indices = np.searchsorted(item_ids, positive["movieId"].to_numpy())
    # 布尔 CSR 中重复的用户–物品坐标合并为一个正反馈。
    binary = csr_matrix(
        (np.ones(len(positive), dtype=bool), (user_indices, item_indices)),
        shape=(len(users), item_ids.size),
        dtype=bool,
    ).astype("float64")
    logger.info(
        "ItemCF 正反馈: %d 个用户，%d 条记录，%d 个唯一用户–物品关系",
        binary.shape[0], len(positive), binary.nnz,
    )
    return binary


def _compute_similarity(binary: csr_matrix, min_cooccurrence: int) -> np.ndarray:
    """通过稀疏乘法计算加权共现、原始共现及归一化相似度。"""
    n_items = binary.shape[1]
    if binary.nnz == 0:
        return np.zeros((n_items, n_items), dtype="float32")

    user_counts = np.diff(binary.indptr)
    iuf_weights = 1.0 / np.log1p(user_counts)
    weighted = csr_matrix(
        (np.repeat(iuf_weights, user_counts), binary.indices, binary.indptr),
        shape=binary.shape,
    )
    cooccurrence = (weighted.T @ binary).toarray()
    cooccurrence_counts = (binary.T @ binary).toarray()
    item_counts = np.asarray(binary.sum(axis=0)).ravel()
    norms = np.sqrt(np.outer(item_counts, item_counts))
    similarity = np.divide(
        cooccurrence, norms, out=np.zeros_like(cooccurrence), where=norms > 0,
    )
    eligible = (
        (cooccurrence_counts >= min_cooccurrence)
        & ~np.eye(n_items, dtype=bool)
    )
    return np.where(eligible, similarity, 0.0).astype("float32")


def _top_neighbors(
    similarity: np.ndarray, item_ids: np.ndarray, top_k: int
) -> tuple[np.ndarray, np.ndarray]:
    """按行提取正相似邻居，同分时按 movieId 升序排列，尾部补齐填充位。"""
    order = np.argsort(-similarity, axis=1, kind="stable")[:, :top_k]
    neighbor_sims = np.take_along_axis(similarity, order, axis=1)
    neighbor_ids = np.where(neighbor_sims > 0, item_ids[order], _PADDING_ID)
    padding = ((0, 0), (0, top_k - order.shape[1]))
    return (
        np.pad(neighbor_ids, padding, constant_values=_PADDING_ID),
        np.pad(neighbor_sims, padding, constant_values=0.0),
    )


def fit_item_cf(
    train: pd.DataFrame,
    item_ids: np.ndarray,
    config: dict[str, Any],
) -> ItemCFModel:
    """训练 IUF 加权 ItemCF，返回每部影片的 Top-K 邻居表。

    Parameters
    ----------
    train : pandas.DataFrame
        包含 userId、movieId、rating 数值列的训练交互表。
    item_ids : numpy.ndarray
        目录内 movieId，一维 int32 数组，严格升序且不重复。
    config : dict of str to Any
        配置字典，item_cf 包含 implicit_threshold、top_k_neighbors
        和 min_cooccurrence，分别为有限实数、非负整数、非负整数。

    Returns
    -------
    ItemCFModel
        包含完整目录的邻居表，邻居 ID 为真实 movieId；空位为 -1 / 0.0。

    Notes
    -----
    目录外交互不计入用户活跃度，重复正反馈只计一次。共现门槛使用
    未加权用户数。无正反馈时返回全填充表；相似度相同时按 movieId 升序。
    users × items 矩阵保持稀疏，仅物品间矩阵转为稠密。输入对象不被修改。
    """
    started = perf_counter()
    threshold, top_k, min_cooccurrence = _validate_inputs(train, item_ids, config)
    logger.info(
        "开始训练 ItemCF: %d 条交互，%d 个物品，Top-K=%d",
        len(train), item_ids.size, top_k,
    )
    binary = _binary_feedback(train, item_ids, threshold)
    similarity = _compute_similarity(binary, min_cooccurrence)
    neighbor_ids, neighbor_sims = _top_neighbors(similarity, item_ids, top_k)
    model = ItemCFModel(item_ids.copy(), neighbor_ids, neighbor_sims)
    logger.info(
        "ItemCF 训练完成: %d 个物品，%d 个有效邻居，耗时 %.3f 秒",
        item_ids.size, np.count_nonzero(neighbor_sims), perf_counter() - started,
    )
    return model
