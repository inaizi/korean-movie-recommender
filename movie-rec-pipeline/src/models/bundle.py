# src/models/bundle.py
"""训练产物的打包、落盘与读取。

把四个模型的参数收进一个 `ModelBundle`，用单个 `.npz` 持久化，使 `train`、
`eval`、`export` 三个阶段可以分开执行而不必重复训练。
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from ..features.content_vector import ContentVectors
from .item_cf import ItemCFModel
from .popularity import PopularityModel
from .svd import SvdModel

logger = logging.getLogger(__name__)

BUNDLE_FILENAME = "models.npz"
LABELS_FILENAME = "model_labels.json"


@dataclass(frozen=True)
class ModelBundle:
    """一次训练产出的全部模型参数。"""

    item_ids: np.ndarray
    item_cf: ItemCFModel
    svd: SvdModel
    popularity: PopularityModel
    content: ContentVectors


def save_bundle(bundle: ModelBundle, cache_dir: Path) -> Path:
    """把模型参数写入 `cache_dir`。

    Returns
    -------
    Path
        `.npz` 文件路径。
    """
    cache_dir.mkdir(parents=True, exist_ok=True)
    archive = cache_dir / BUNDLE_FILENAME
    np.savez_compressed(
        archive,
        item_ids=bundle.item_ids,
        cf_neighbor_ids=bundle.item_cf.neighbor_ids,
        cf_neighbor_sims=bundle.item_cf.neighbor_sims,
        svd_item_factors=bundle.svd.item_factors,
        svd_item_bias=bundle.svd.item_bias,
        svd_global_mean=np.float32(bundle.svd.global_mean),
        popularity_scores=bundle.popularity.scores,
        popularity_counts=bundle.popularity.interaction_counts,
        popularity_global_mean=np.float32(bundle.popularity.global_mean),
        popularity_prior=np.float32(bundle.popularity.prior_strength),
        content_vectors=bundle.content.vectors,
    )
    labels = {
        "genreLabels": list(bundle.content.genre_labels),
        "decadeLabels": list(bundle.content.decade_labels),
        "peopleLabels": list(bundle.content.people_labels),
        "blocks": {
            name: [int(bounds.start), int(bounds.stop)]
            for name, bounds in bundle.content.block_slices.items()
        },
        "nFactors": int(bundle.svd.n_factors),
    }
    (cache_dir / LABELS_FILENAME).write_text(
        json.dumps(labels, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    logger.info("模型参数写入 %s（%.1f MB）", archive, archive.stat().st_size / (1 << 20))
    return archive


def load_bundle(cache_dir: Path) -> ModelBundle:
    """从 `cache_dir` 读回模型参数。

    Raises
    ------
    FileNotFoundError
        缺少 `.npz` 或标签文件时抛出。
    """
    archive = cache_dir / BUNDLE_FILENAME
    labels_path = cache_dir / LABELS_FILENAME
    if not archive.exists() or not labels_path.exists():
        raise FileNotFoundError(f"未找到训练产物 {archive}，请先跑 --stage train")

    data = np.load(archive)
    labels = json.loads(labels_path.read_text(encoding="utf-8"))
    item_ids = data["item_ids"]

    return ModelBundle(
        item_ids=item_ids,
        item_cf=ItemCFModel(
            item_ids=item_ids,
            neighbor_ids=data["cf_neighbor_ids"],
            neighbor_sims=data["cf_neighbor_sims"],
        ),
        svd=SvdModel(
            item_ids=item_ids,
            item_factors=data["svd_item_factors"],
            item_bias=data["svd_item_bias"],
            global_mean=float(data["svd_global_mean"]),
            n_factors=int(labels["nFactors"]),
        ),
        popularity=PopularityModel(
            item_ids=item_ids,
            scores=data["popularity_scores"],
            interaction_counts=data["popularity_counts"],
            global_mean=float(data["popularity_global_mean"]),
            prior_strength=float(data["popularity_prior"]),
        ),
        content=ContentVectors(
            item_ids=item_ids,
            vectors=data["content_vectors"],
            genre_labels=tuple(labels["genreLabels"]),
            decade_labels=tuple(labels["decadeLabels"]),
            people_labels=tuple(labels["peopleLabels"]),
            block_slices={
                name: slice(bounds[0], bounds[1])
                for name, bounds in labels["blocks"].items()
            },
        ),
    )
