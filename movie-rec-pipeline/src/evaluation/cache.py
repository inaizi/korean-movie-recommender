# src/evaluation/cache.py
"""绑定训练来源、模型文件和评估采样，拒绝静默混用旧缓存。"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pandas as pd

from ..models.bundle import BUNDLE_FILENAME, LABELS_FILENAME

CACHE_VERSION = 1
TRAINING_MANIFEST = "training_manifest.json"
SPLIT_MANIFEST = "split_manifest.json"
TRAINING_ARTIFACTS = (BUNDLE_FILENAME, LABELS_FILENAME, "train.parquet")
SAMPLING_KEYS = ("min_test_interactions", "max_eval_users", "random_state")


def file_digest(path: Path) -> str:
    """对内容而非 mtime 取指纹；复制目录或原位替换文件仍可正确判定。"""
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def training_fingerprint(config: dict[str, Any], catalog: pd.DataFrame) -> dict[str, Any]:
    """只包含影响模型的参数；CF 中性点与 MMR 参数属于推理配置。"""
    parameters = {key: config[key] for key in (
        "svd", "popularity", "content_vector", "genres", "genres_excluded",
    )}
    parameters = {
        **parameters,
        "item_cf": {key: value for key, value in config["item_cf"].items()
                    if key != "cf_neutral_rating"},
        "test_ratio": config["evaluation"]["test_ratio"],
        "genre_order": list(config["genres"]),
    }
    records = catalog.to_json(orient="records", force_ascii=False, double_precision=15)
    return {
        "parameters": parameters,
        "catalog_sha256": hashlib.sha256(records.encode("utf-8")).hexdigest(),
        "ratings_sha256": file_digest(Path(config["paths"]["movielens_dir"]) / "ratings.csv"),
    }


def _write_manifest(path: Path, data: dict[str, Any]) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def _read_manifest(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) and data.get("version") == CACHE_VERSION else None
    except (OSError, ValueError):
        return None


def save_training_manifest(config: dict[str, Any], fingerprint: dict[str, Any]) -> None:
    """成功写完模型和训练集后最后提交 metadata；旧缓存不自动认领来源。"""
    directory = Path(config["paths"]["cache_dir"])
    _write_manifest(directory / TRAINING_MANIFEST, {
        "version": CACHE_VERSION,
        "fingerprint": fingerprint,
        "artifacts": {name: file_digest(directory / name) for name in TRAINING_ARTIFACTS},
    })


def validate_training_cache(config: dict[str, Any], catalog: pd.DataFrame) -> dict[str, Any]:
    """eval/export 共用检查，确保模型、训练交互与当前配置/目录来自同一次训练。"""
    directory = Path(config["paths"]["cache_dir"])
    manifest = _read_manifest(directory / TRAINING_MANIFEST)
    if manifest is None:
        raise ValueError("训练缓存缺少有效来源 metadata；请先运行 --stage train")
    fingerprint = training_fingerprint(config, catalog)
    if manifest.get("fingerprint") != fingerprint:
        raise ValueError("数据、影片目录或训练配置已改变；请先运行 --stage train")
    artifacts = manifest.get("artifacts")
    if not isinstance(artifacts, dict) or set(artifacts) != set(TRAINING_ARTIFACTS):
        raise ValueError("训练缓存 metadata 不完整；请先运行 --stage train")
    for name in TRAINING_ARTIFACTS:
        path = directory / name
        if not path.is_file() or file_digest(path) != artifacts[name]:
            raise ValueError(f"训练缓存 {name} 缺失或与 metadata 不匹配；请先运行 --stage train")
    return fingerprint


def _split_identity(config: dict[str, Any], fingerprint: dict[str, Any]) -> dict[str, Any]:
    return {
        "version": CACHE_VERSION,
        "training": fingerprint,
        "sampling": {key: config["evaluation"][key] for key in SAMPLING_KEYS},
    }


def save_split_manifest(config: dict[str, Any], fingerprint: dict[str, Any]) -> None:
    directory = Path(config["paths"]["cache_dir"])
    _write_manifest(directory / SPLIT_MANIFEST, {
        **_split_identity(config, fingerprint),
        "sha256": file_digest(directory / "split.npz"),
    })


def split_cache_matches(config: dict[str, Any], fingerprint: dict[str, Any]) -> bool:
    directory = Path(config["paths"]["cache_dir"])
    manifest = _read_manifest(directory / SPLIT_MANIFEST)
    path = directory / "split.npz"
    if manifest is None or not path.is_file():
        return False
    expected = {**_split_identity(config, fingerprint), "sha256": file_digest(path)}
    return manifest == expected
