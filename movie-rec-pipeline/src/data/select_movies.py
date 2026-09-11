# src/data/select_movies.py
"""候选池构建与最终选片。

分两步：

1. `build_candidate_pool()` —— 从 ml-32m 的评分数据统计每部影片的评分数与均分，
   按评分数降序取候选池，并接上 `links.csv` 的 IMDb ID。
2. `finalise_selection()` —— 在韩语元数据抓取完成后，剔除信息不全的影片，
   按评分数顺序取满目标数量。

拆成两步是因为第二步依赖网络抓取结果，而第一步只依赖本地数据。
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Iterable

import pandas as pd

from .genre_map import parse_genres, to_korean

logger = logging.getLogger(__name__)

_RATINGS_DTYPE = {"userId": "int32", "movieId": "int32", "rating": "float32"}


def load_rating_statistics(config: dict[str, Any]) -> pd.DataFrame:
    """统计每部影片的评分数与算术均分。

    Returns
    -------
    pandas.DataFrame
        列为 `movieId`、`rating_count`、`rating_mean`，按 `rating_count` 降序。
    """
    ratings_path = Path(config["paths"]["movielens_dir"]) / "ratings.csv"
    logger.info("读取评分数据 %s", ratings_path)
    ratings = pd.read_csv(
        ratings_path,
        usecols=["movieId", "rating"],
        dtype={"movieId": "int32", "rating": "float32"},
    )
    grouped = ratings.groupby("movieId")["rating"].agg(["count", "mean"])
    grouped.columns = ["rating_count", "rating_mean"]
    statistics = grouped.reset_index().sort_values("rating_count", ascending=False)
    logger.info("影片总数 %d，评分总数 %d", len(statistics), len(ratings))
    return statistics.reset_index(drop=True)


def bayesian_average(
    statistics: pd.DataFrame, config: dict[str, Any]
) -> pd.Series:
    """贝叶斯平均分。

    `score = (v / (v + m)) * R + (m / (v + m)) * C`，其中 `v` 为影片评分数，
    `R` 为影片均分，`C` 为全局均分，`m` 取候选池评分数的指定分位数。

    Notes
    -----
    相对算术均分，该式抑制了评分数少的影片凭偶然高分冲到榜首。
    """
    quantile = float(config["popularity"]["prior_strength_quantile"])
    prior_strength = float(statistics["rating_count"].quantile(quantile))
    global_mean = float(
        (statistics["rating_count"] * statistics["rating_mean"]).sum()
        / statistics["rating_count"].sum()
    )
    counts = statistics["rating_count"].astype("float64")
    means = statistics["rating_mean"].astype("float64")
    return (counts / (counts + prior_strength)) * means + (
        prior_strength / (counts + prior_strength)
    ) * global_mean


def build_candidate_pool(config: dict[str, Any]) -> pd.DataFrame:
    """构建候选池。

    Returns
    -------
    pandas.DataFrame
        列为 `movieId`、`title`、`genres`、`genres_ko`、`year`、`imdb_id`、
        `rating_count`、`rating_mean`、`bayesian_score`，按 `rating_count` 降序。
    """
    selection = config["selection"]
    dataset_dir = Path(config["paths"]["movielens_dir"])

    statistics = load_rating_statistics(config)
    statistics = statistics[statistics["rating_count"] >= int(selection["min_rating_count"])]
    statistics = statistics.head(int(selection["candidate_pool_size"])).copy()
    statistics["bayesian_score"] = bayesian_average(statistics, config)

    movies = pd.read_csv(dataset_dir / "movies.csv", dtype={"movieId": "int32"})
    links = pd.read_csv(
        dataset_dir / "links.csv",
        dtype={"movieId": "int32", "imdbId": "string", "tmdbId": "string"},
    )

    pool = statistics.merge(movies, on="movieId", how="left").merge(
        links[["movieId", "imdbId"]], on="movieId", how="left"
    )
    pool = pool[pool["imdbId"].notna()].copy()
    pool["imdb_id"] = "tt" + pool["imdbId"].str.zfill(7)
    pool["year"] = _extract_year(pool["title"])
    pool["genres_parsed"] = pool["genres"].map(lambda raw: parse_genres(raw, config))
    pool["genres_ko"] = pool["genres_parsed"].map(lambda labels: to_korean(labels, config))
    pool["title_clean"] = pool["title"].str.replace(r"\s*\(\d{4}\)\s*$", "", regex=True)

    # 类型为空的影片（MovieLens 标记为 "(no genres listed)"）无法参与类型筛选，
    # 其内容向量的类型分块也全为零，直接排除。
    without_genre = int((pool["genres_parsed"].str.len() == 0).sum())
    pool = pool[pool["genres_parsed"].str.len() > 0]
    if without_genre:
        logger.info("排除无类型影片 %d 部", without_genre)

    columns = [
        "movieId", "title", "title_clean", "genres", "genres_parsed", "genres_ko",
        "year", "imdb_id", "rating_count", "rating_mean", "bayesian_score",
    ]
    pool = pool[columns].reset_index(drop=True)
    logger.info(
        "候选池 %d 部（评分数下限 %d，上限取前 %d）",
        len(pool), selection["min_rating_count"], selection["candidate_pool_size"],
    )
    return pool


def _extract_year(titles: pd.Series) -> pd.Series:
    """从 `"Toy Story (1995)"` 这样的标题里抽出年份。"""
    extracted = titles.str.extract(r"\((\d{4})\)\s*$", expand=False)
    return pd.to_numeric(extracted, errors="coerce").astype("Int64")


def finalise_selection(
    pool: pd.DataFrame,
    complete_movie_ids: Iterable[int],
    config: dict[str, Any],
) -> pd.DataFrame:
    """在候选池中保留元数据完整的影片，按评分数顺序取满目标数量。

    Parameters
    ----------
    pool : pandas.DataFrame
        `build_candidate_pool()` 的输出。
    complete_movie_ids : iterable of int
        韩语标题、简介、海报三者齐全的影片 `movieId`。
    config : dict
        `load_config()` 的返回值。

    Returns
    -------
    pandas.DataFrame
        入选影片，按 `rating_count` 降序。

    Raises
    ------
    RuntimeError
        完整影片数不足降级目标时抛出。
    """
    selection = config["selection"]
    target = int(selection["target_movie_count"])
    fallback = int(selection["fallback_movie_count"])

    complete = set(int(movie_id) for movie_id in complete_movie_ids)
    eligible = pool[pool["movieId"].isin(complete)].copy()
    logger.info("候选池 %d 部中元数据完整 %d 部", len(pool), len(eligible))

    if len(eligible) >= target:
        chosen = eligible.head(target)
    elif len(eligible) >= fallback:
        logger.warning(
            "完整影片 %d 部不足目标 %d 部，全部保留（下限 %d 部）",
            len(eligible), target, fallback,
        )
        chosen = eligible
    else:
        raise RuntimeError(
            f"元数据完整的影片仅 {len(eligible)} 部，低于降级目标 {fallback} 部。"
            "需要扩大候选池或补充 TMDB Key。"
        )
    return chosen.reset_index(drop=True)
