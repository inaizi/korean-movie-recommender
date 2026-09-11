# src/config.py
"""配置加载。

`config.yaml` 中的相对路径一律相对于 `movie-rec-pipeline/` 目录解析，
使得管线可以从任意工作目录调用。
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = PIPELINE_ROOT / "config.yaml"

_PATH_KEYS = (
    "movielens_dir",
    "cache_dir",
    "results_dir",
    "figures_dir",
    "logs_dir",
    "app_assets_dir",
    "app_posters_dir",
    "app_poster_map",
)


@lru_cache(maxsize=1)
def load_config(path: Path | None = None) -> dict[str, Any]:
    """读取 config.yaml，并把 `paths` 下的相对路径解析为绝对路径。

    Parameters
    ----------
    path : Path, optional
        配置文件路径，默认使用 `movie-rec-pipeline/config.yaml`。

    Returns
    -------
    dict
        配置字典。`paths` 下的每一项都是 `pathlib.Path` 绝对路径。
    """
    config_path = path or CONFIG_PATH
    with config_path.open("r", encoding="utf-8") as handle:
        config: dict[str, Any] = yaml.safe_load(handle)

    paths = config.setdefault("paths", {})
    for key in _PATH_KEYS:
        if key in paths:
            paths[key] = (PIPELINE_ROOT / paths[key]).resolve()
    return config


def ensure_dirs(config: dict[str, Any]) -> None:
    """创建管线运行所需的输出目录。"""
    paths = config["paths"]
    for key in ("cache_dir", "results_dir", "figures_dir", "logs_dir",
                "app_assets_dir", "app_posters_dir"):
        Path(paths[key]).mkdir(parents=True, exist_ok=True)
