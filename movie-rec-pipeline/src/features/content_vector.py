# src/features/content_vector.py
"""影片内容向量：类型、年代、高频演职员与韩语简介四个分块。

类型和演职员采用多位命中编码，年代采用十年桶 one-hot 编码。简介采用字符级
TF-IDF 与 TruncatedSVD，文本分块先按行 L2 归一化，拼接后再次整体归一化。
"""

from __future__ import annotations

import logging
from collections import Counter
from dataclasses import dataclass
from itertools import accumulate
from typing import Any

import numpy as np
import pandas as pd
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer

from src.data.genre_map import genre_index, genre_order

logger = logging.getLogger(__name__)

_CONTRACT_DIMENSIONS = 64
_YEARS_PER_DECADE = 10
_SVD_MIN_FEATURES = 2
_BLOCK_NAMES = ("genre", "decade", "people", "text")
_REQUIRED_COLUMNS = (
    "movieId", "genres_parsed", "year", "directors", "cast", "overview",
)


@dataclass(frozen=True)
class ContentVectors:
    """按目录行顺序排列的内容向量及各分块的维度元数据。"""

    item_ids: np.ndarray
    vectors: np.ndarray
    genre_labels: tuple[str, ...]
    decade_labels: tuple[str, ...]
    people_labels: tuple[str, ...]
    block_slices: dict[str, slice]


def _block_layout(
    settings: dict[str, Any],
) -> tuple[dict[str, int], dict[str, slice]]:
    """校验分块维度并生成连续的切片。"""
    values = {name: settings[f"{name}_dims"] for name in _BLOCK_NAMES}
    description = ", ".join(f"{name}_dims={size}" for name, size in values.items())
    if any(
        isinstance(size, bool) or not isinstance(size, (int, np.integer)) or size <= 0
        for size in values.values()
    ):
        raise ValueError(f"各分块维度必须为正整数：{description}")
    dimensions = {name: int(size) for name, size in values.items()}
    total = sum(dimensions.values())
    if total != _CONTRACT_DIMENSIONS:
        raise ValueError(
            f"内容向量总维度必须为 {_CONTRACT_DIMENSIONS}，实际为 {total}："
            f"{description}"
        )
    boundaries = tuple(accumulate(dimensions.values(), initial=0))
    slices = {
        name: slice(boundaries[index], boundaries[index + 1])
        for index, name in enumerate(dimensions)
    }
    logger.info("内容向量分块维度：%s，总维度=%d", description, total)
    return dimensions, slices


def _catalog_item_ids(catalog: pd.DataFrame) -> np.ndarray:
    """校验必需列，并按输入顺序返回 int32 影片 ID。"""
    missing = tuple(name for name in _REQUIRED_COLUMNS if name not in catalog.columns)
    if missing:
        raise ValueError(f"catalog 缺少必需列：{', '.join(missing)}")
    if not catalog.columns.is_unique:
        raise ValueError("catalog 列名必须唯一")
    values = pd.to_numeric(catalog["movieId"], errors="raise").to_numpy(
        dtype=np.float64, na_value=np.nan,
    )
    bounds = np.iinfo(np.int32)
    if not np.all(
        np.isfinite(values) & (values == np.floor(values))
        & (values >= bounds.min) & (values <= bounds.max)
    ):
        raise ValueError("catalog.movieId 必须为 int32 范围内的非缺失整数")
    return values.astype(np.int32)


def _string_groups(series: pd.Series) -> tuple[frozenset[str], ...]:
    """将列表或元组转换为每片去重的非空标签集合。"""
    if any(
        not isinstance(labels, (list, tuple))
        or any(not isinstance(label, str) for label in labels)
        for labels in series
    ):
        raise ValueError(f"catalog.{series.name} 的每一项必须为字符串列表或元组")
    return tuple(frozenset(label for label in labels if label) for labels in series)


def _hit_block(
    groups: tuple[frozenset[str], ...], positions: dict[str, int], dimensions: int,
) -> np.ndarray:
    """按标签下标构造 float32 命中矩阵。"""
    present = tuple(
        frozenset(positions[label] for label in labels if label in positions)
        for labels in groups
    )
    return np.fromiter(
        (column in labels for labels in present for column in range(dimensions)),
        dtype=np.float32, count=len(groups) * dimensions,
    ).reshape(len(groups), dimensions)


def _decade_block(
    years: pd.Series, dimensions: int, minimum_year: int,
) -> tuple[np.ndarray, tuple[str, ...]]:
    """按十年分桶；缺失年份为零，区间外年份归入首尾桶。"""
    values = pd.to_numeric(years, errors="raise").to_numpy(
        dtype=np.float64, na_value=np.nan,
    )
    if np.any(np.isinf(values)):
        raise ValueError("catalog.year 必须为有限年份或缺失值")
    buckets = np.clip(
        np.floor((values - minimum_year) / _YEARS_PER_DECADE) + 1,
        0, dimensions - 1,
    )
    block = (buckets[:, None] == np.arange(dimensions)).astype(np.float32)
    if dimensions == 1:
        return block, ("전체 연도",)
    starts = tuple(
        minimum_year + offset * _YEARS_PER_DECADE for offset in range(dimensions - 1)
    )
    labels = (
        f"{minimum_year} 이전", *(f"{year}s" for year in starts[:-1]),
        f"{starts[-1]}s 이후",
    )
    return block, labels


def _people_block(
    catalog: pd.DataFrame, dimensions: int,
) -> tuple[np.ndarray, tuple[str, ...]]:
    """按出演或执导的影片数选人；同频人名按字典序排列。"""
    directors = _string_groups(catalog["directors"])
    cast = _string_groups(catalog["cast"])
    groups = tuple(director | actors for director, actors in zip(directors, cast))
    counts = Counter(name for names in groups for name in names)
    labels = tuple(sorted(counts, key=lambda name: (-counts[name], name))[:dimensions])
    positions = {name: index for index, name in enumerate(labels)}
    logger.info("入选演职员人名数：%d，分块维度：%d", len(labels), dimensions)
    return _hit_block(groups, positions, dimensions), labels


def _normalize_rows(values: np.ndarray) -> np.ndarray:
    """按行 L2 归一化，全零行保持全零。"""
    norms = np.linalg.norm(values, axis=1, keepdims=True)
    return values / np.where(norms > 0, norms, np.float32(1))


def _text_block(
    overviews: pd.Series, settings: dict[str, Any], random_state: int,
) -> np.ndarray:
    """构造归一化文本分块；空词表为零，小矩阵降维后补零。"""
    dimensions = int(settings["text_dims"])
    documents = tuple("" if pd.isna(value) else value for value in overviews)
    if any(not isinstance(document, str) for document in documents):
        raise ValueError("catalog.overview 的每一项必须为字符串或缺失值")
    empty = np.zeros((len(documents), dimensions), dtype=np.float32)
    if not documents:
        logger.info("TF-IDF 词表规模：0")
        return empty
    vectorizer = TfidfVectorizer(
        analyzer="char", ngram_range=tuple(settings["tfidf_char_ngram"]),
        max_features=settings["tfidf_max_features"], dtype=np.float32,
    )
    try:
        tfidf = vectorizer.fit_transform(documents)
    except ValueError as error:
        if "empty vocabulary" not in str(error):
            raise
        logger.info("TF-IDF 词表规模：0")
        return empty
    logger.info("TF-IDF 词表规模：%d", tfidf.shape[1])
    if tfidf.shape[1] < _SVD_MIN_FEATURES:
        reduced = tfidf.toarray()
    else:
        reducer = TruncatedSVD(
            n_components=min(dimensions, *tfidf.shape), random_state=random_state,
        )
        with np.errstate(divide="ignore", invalid="ignore"):
            reduced = reducer.fit_transform(tfidf)
    normalized = _normalize_rows(reduced.astype(np.float32, copy=False))
    return np.pad(normalized, ((0, 0), (0, dimensions - normalized.shape[1])))


def build_content_vectors(
    catalog: pd.DataFrame, config: dict[str, Any],
) -> ContentVectors:
    """构造内容特征向量。

    Parameters
    ----------
    catalog : pandas.DataFrame
        含 movieId、genres_parsed、year、directors、cast、overview 列的目录。
        类型与人名为字符串列表或元组，年份可缺失，简介可为空字符串。
    config : dict[str, Any]
        配置字典；使用 content_vector、genres 与 svd.random_state。

    Returns
    -------
    ContentVectors
        输入行顺序的 int32 ID、float32 向量、标签及连续分块切片。

    Notes
    -----
    总维度由四个配置维度求和并校验。非零行的 L2 范数为 1，全零行不变。
    people_labels 仅含实际入选人名，不足配置维度时其余列为零。
    文本先归一化再拼接；可用维度不足时补零。输入目录和配置保持不变。
    """
    settings = config["content_vector"]
    dimensions, slices = _block_layout(settings)
    item_ids = _catalog_item_ids(catalog)
    genre_labels = genre_order(config)
    genre = _hit_block(
        _string_groups(catalog["genres_parsed"]), genre_index(config), dimensions["genre"],
    )
    decade, decade_labels = _decade_block(
        catalog["year"], dimensions["decade"], int(settings["decade_min_year"]),
    )
    people, people_labels = _people_block(catalog, dimensions["people"])
    text = _text_block(catalog["overview"], settings, config["svd"]["random_state"])
    vectors = _normalize_rows(np.concatenate((genre, decade, people, text), axis=1))
    return ContentVectors(
        item_ids=item_ids, vectors=vectors, genre_labels=genre_labels,
        decade_labels=decade_labels, people_labels=people_labels, block_slices=slices,
    )
