# src/evaluation/protocol.py
"""评估协议：按时间戳的逐用户留出法切分。

对每个用户，按 `timestamp` 升序排列其全部交互，取最后 `test_ratio` 比例作为测试集，
其余作为训练集。这种切法模拟"用历史行为预测未来行为"，比随机切分更贴近推荐系统
的实际使用方式——随机切分会把未来信息泄漏进训练集，指标虚高。

评分 `>= implicit_threshold` 的测试集物品记为相关物品；低分交互只表示"看过"，
不作为推荐命中的目标。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Split:
    """一次留出法切分的结果。

    Attributes
    ----------
    train : pandas.DataFrame
        训练交互，列为 `userId`、`movieId`、`rating`、`timestamp`。
    test_relevant : dict[int, frozenset[int]]
        每个评估用户在测试期的相关物品集合。
    item_ids : numpy.ndarray
        参与评估的物品全集，即入选目录的 `movieId`，升序。
    """

    train: pd.DataFrame
    test_relevant: dict[int, frozenset[int]]
    item_ids: np.ndarray


def load_ratings(config: dict[str, Any], item_ids: Iterable[int]) -> pd.DataFrame:
    """读取评分数据并裁剪到目录内的物品。

    Parameters
    ----------
    config : dict
        `load_config()` 的返回值。
    item_ids : iterable of int
        入选目录的 `movieId`。

    Returns
    -------
    pandas.DataFrame
        列为 `userId`、`movieId`、`rating`、`timestamp`。
    """
    ratings_path = Path(config["paths"]["movielens_dir"]) / "ratings.csv"
    logger.info("读取评分数据 %s", ratings_path)
    ratings = pd.read_csv(
        ratings_path,
        dtype={
            "userId": "int32",
            "movieId": "int32",
            "rating": "float32",
            "timestamp": "int64",
        },
    )
    keep = np.fromiter(item_ids, dtype="int32")
    trimmed = ratings[ratings["movieId"].isin(keep)].copy()
    logger.info(
        "裁剪到目录内物品：%d 条交互，%d 个用户，%d 部影片",
        len(trimmed), trimmed["userId"].nunique(), trimmed["movieId"].nunique(),
    )
    return trimmed


def temporal_holdout(
    ratings: pd.DataFrame, item_ids: Iterable[int], config: dict[str, Any]
) -> Split:
    """逐用户按时间戳切出训练集与测试集。

    Parameters
    ----------
    ratings : pandas.DataFrame
        `load_ratings()` 的输出。
    item_ids : iterable of int
        入选目录的 `movieId`。
    config : dict
        `load_config()` 的返回值。

    Returns
    -------
    Split
        训练交互、评估用户的相关物品集合、物品全集。

    Notes
    -----
    交互数少于 `1 / test_ratio` 的用户切不出测试集，其全部交互归入训练集；
    测试期相关物品数少于 `min_test_interactions` 的用户不参与指标计算，
    但其训练交互仍然保留，用于拟合模型。
    """
    settings = config["evaluation"]
    test_ratio = float(settings["test_ratio"])
    min_relevant = int(settings["min_test_interactions"])
    threshold = float(config["item_cf"]["implicit_threshold"])
    max_users = int(settings["max_eval_users"])
    rng = np.random.default_rng(int(settings["random_state"]))

    ordered = ratings.sort_values(["userId", "timestamp", "movieId"], kind="stable")
    position = ordered.groupby("userId").cumcount()
    total = ordered.groupby("userId")["movieId"].transform("size")
    test_size = np.floor(total * test_ratio).astype("int64")
    is_test = position >= (total - test_size)

    train = ordered[~is_test].copy()
    test = ordered[is_test]

    relevant_rows = test[test["rating"] >= threshold]
    grouped = relevant_rows.groupby("userId")["movieId"].apply(frozenset)
    eligible = {
        int(user_id): items
        for user_id, items in grouped.items()
        if len(items) >= min_relevant
    }

    if len(eligible) > max_users:
        sampled_keys = rng.choice(
            np.fromiter(eligible.keys(), dtype="int64"), size=max_users, replace=False
        )
        eligible = {int(user_id): eligible[int(user_id)] for user_id in sampled_keys}

    logger.info(
        "切分完成：训练 %d 条，测试 %d 条，评估用户 %d 个（相关物品下限 %d，评分下限 %.1f）",
        len(train), len(test), len(eligible), min_relevant, threshold,
    )
    return Split(
        train=train.reset_index(drop=True),
        test_relevant=eligible,
        item_ids=np.sort(np.fromiter(item_ids, dtype="int32")),
    )
