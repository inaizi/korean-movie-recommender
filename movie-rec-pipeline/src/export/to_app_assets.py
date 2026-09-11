# src/export/to_app_assets.py
"""把离线训练产物导出为 App 端的静态资源。

导出五份 JSON 与一份 TypeScript 海报映射：

| 文件 | 内容 |
|------|------|
| `movies.json` | 影片目录：韩语标题、简介、类型、演职员、海报占位 |
| `neighbors.json` | ItemCF 的 Top-K 邻居表 |
| `svd_factors.json` | 物品隐向量、物品偏置、全局均分 |
| `content_vectors.json` | 64 维内容特征向量与分块说明 |
| `stats.json` | 热度分、类型/年代/人名标签、在线推荐默认参数 |
| `posterMap.ts` | `movieId` 到 `require()` 的静态映射 |

四份数值文件里的浮点一律保留 `_FLOAT_PRECISION` 位小数，在不影响推荐排序的前提下
把体积压到 App 可接受的范围。
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Sequence

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

_FLOAT_PRECISION = 5
_POSTER_MAP_HEADER = """// src/data/posterMap.ts
// 由 movie-rec-pipeline 的 to_app_assets.py 生成，请勿手改。
// Metro 只能解析静态字面量路径，因此这里必须是逐条展开的 require()。

export const posterMap: Record<number, number> = {
"""
_POSTER_MAP_FOOTER = """};

export function posterOf(movieId: number): number | undefined {
  return posterMap[movieId];
}
"""


def _round(values: np.ndarray) -> list[Any]:
    """把数组四舍五入到导出精度并转成原生 Python 列表。"""
    return np.round(np.asarray(values, dtype="float64"), _FLOAT_PRECISION).tolist()


def _write_json(path: Path, payload: Any) -> Path:
    """写 UTF-8 JSON，保留韩文原字符。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    logger.info("导出 %s（%.1f KB）", path.name, path.stat().st_size / 1024)
    return path


def export_movies(catalog: pd.DataFrame, genre_labels: Sequence[str],
                  output_dir: Path) -> Path:
    """导出影片目录。

    Parameters
    ----------
    catalog : pandas.DataFrame
        数据阶段产出的目录，含韩语元数据与海报信息。
    genre_labels : sequence of str
        类型向量的英文标签顺序，用于把影片类型转成下标。
    output_dir : Path
        App 静态资源目录。

    Returns
    -------
    Path
        写出的 `movies.json` 路径。
    """
    genre_position = {label: index for index, label in enumerate(genre_labels)}
    records = []
    for row in catalog.itertuples(index=False):
        parsed = list(row.genres_parsed or [])
        records.append(
            {
                "id": int(row.movieId),
                "title": row.ko_title,
                "originalTitle": row.title_clean,
                "year": int(row.year) if pd.notna(row.year) else None,
                "runtime": (
                    int(row.runtime_minutes) if pd.notna(row.runtime_minutes) else None
                ),
                "genres": list(row.genres_ko or []),
                "genreIds": [genre_position[label] for label in parsed
                             if label in genre_position],
                "overview": row.overview,
                "directors": list(row.directors or []),
                "cast": list(row.cast or []),
                "rating": round(float(row.rating_mean), 2),
                "ratingCount": int(row.rating_count),
                "blurhash": row.blurhash,
                "posterWidth": int(row.poster_width),
                "posterHeight": int(row.poster_height),
            }
        )
    return _write_json(output_dir / "movies.json", records)


def export_neighbors(item_ids: np.ndarray, neighbor_ids: np.ndarray,
                     neighbor_sims: np.ndarray, output_dir: Path) -> Path:
    """导出 ItemCF 邻居表。

    Notes
    -----
    App 端按 `itemIds` 的下标顺序读取，`neighborIds` 中的 -1 为填充位，需跳过。
    """
    payload = {
        "itemIds": [int(value) for value in item_ids],
        "neighborIds": [[int(value) for value in row] for row in neighbor_ids],
        "neighborSims": [_round(row) for row in neighbor_sims],
    }
    return _write_json(output_dir / "neighbors.json", payload)


def export_svd(item_ids: np.ndarray, item_factors: np.ndarray,
               item_bias: np.ndarray, global_mean: float, output_dir: Path) -> Path:
    """导出 SVD 物品隐向量与偏置。"""
    payload = {
        "itemIds": [int(value) for value in item_ids],
        "nFactors": int(item_factors.shape[1]),
        "globalMean": round(float(global_mean), _FLOAT_PRECISION),
        "itemBias": _round(item_bias),
        "itemFactors": [_round(row) for row in item_factors],
    }
    return _write_json(output_dir / "svd_factors.json", payload)


def export_content_vectors(item_ids: np.ndarray, vectors: np.ndarray,
                           block_slices: dict[str, slice], output_dir: Path) -> Path:
    """导出内容特征向量与分块边界。"""
    payload = {
        "itemIds": [int(value) for value in item_ids],
        "dims": int(vectors.shape[1]),
        "blocks": {
            name: {"start": int(bounds.start), "stop": int(bounds.stop)}
            for name, bounds in block_slices.items()
        },
        "vectors": [_round(row) for row in vectors],
    }
    return _write_json(output_dir / "content_vectors.json", payload)


def export_stats(item_ids: np.ndarray, popularity: np.ndarray,
                 labels: dict[str, Sequence[str]], config: dict[str, Any],
                 output_dir: Path) -> Path:
    """导出热度分、标签表与在线推荐默认参数。

    Parameters
    ----------
    item_ids : numpy.ndarray
        与 `popularity` 对齐的 `movieId`。
    popularity : numpy.ndarray
        归一化到 [0, 1] 的热度分。
    labels : dict
        含 `genresKo`、`genresEn`、`decades`、`people` 四组标签。
    config : dict
        `load_config()` 的返回值，用于导出在线推荐默认参数。
    output_dir : Path
        App 静态资源目录。
    """
    recommender = config["recommender"]
    payload = {
        "itemIds": [int(value) for value in item_ids],
        "popularity": _round(popularity),
        "labels": {name: list(values) for name, values in labels.items()},
        "recommender": {
            "weightTransitionN": int(recommender["weight_transition_n"]),
            "mmrLambda": float(recommender["mmr_lambda"]),
            "mmrPoolSize": int(recommender["mmr_pool_size"]),
            "topN": int(recommender["top_n"]),
            "implicitThreshold": float(config["item_cf"]["implicit_threshold"]),
            "cfNeutralRating": float(config["item_cf"]["cf_neutral_rating"]),
        },
        "attribution": (
            "데이터 출처: MovieLens (GroupLens) · Wikidata · "
            "한국어 위키백과 (CC BY-SA 4.0)"
        ),
    }
    return _write_json(output_dir / "stats.json", payload)


def export_poster_map(item_ids: Sequence[int], output_path: Path) -> Path:
    """生成 `posterMap.ts`。

    Notes
    -----
    Metro 打包器只能解析字面量路径的 `require()`，无法在运行时按变量拼路径，
    因此 800 条映射必须逐条展开写死。
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        f"  {int(movie_id)}: require('../../assets/posters/{int(movie_id)}.jpg'),"
        for movie_id in item_ids
    ]
    output_path.write_text(
        _POSTER_MAP_HEADER + "\n".join(lines) + "\n" + _POSTER_MAP_FOOTER,
        encoding="utf-8",
    )
    logger.info("导出 %s（%d 条映射）", output_path.name, len(lines))
    return output_path
