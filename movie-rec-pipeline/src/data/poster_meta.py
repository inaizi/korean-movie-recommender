# src/data/poster_meta.py
"""海报的尺寸与 blurhash 计算。

App 端用 `expo-image` 的 blurhash 占位实现渐进加载，需要在离线阶段为每张海报
预先算好占位串；同时记录真实宽高，供卡片按比例布局，避免首帧跳动。
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import blurhash
import pandas as pd
from PIL import Image

logger = logging.getLogger(__name__)

_BLURHASH_MAX_EDGE = 64


def compute_blurhash(image_path: Path, components: tuple[int, int]) -> str:
    """计算海报的 blurhash 串。

    Parameters
    ----------
    image_path : Path
        海报文件路径。
    components : tuple of int
        `(x_components, y_components)`，取值范围 1-9。

    Returns
    -------
    str
        blurhash 编码串。
    """
    with Image.open(image_path) as image:
        thumbnail = image.convert("RGB")
        thumbnail.thumbnail((_BLURHASH_MAX_EDGE, _BLURHASH_MAX_EDGE), Image.LANCZOS)
        return blurhash.encode(
            thumbnail, x_components=components[0], y_components=components[1]
        )


def is_usable_poster(width: int, height: int, config: dict[str, Any]) -> bool:
    """判断一张图能否作为海报使用。

    韩语维基条目的首图未必是海报——部分条目的首图是剧照或横版宣传图。
    App 的海报槽位是 2:3 竖版，横图放进去会被裁坏，因此按宽高比与最小宽度筛掉。

    Parameters
    ----------
    width, height : int
        图片像素尺寸。
    config : dict
        `load_config()` 的返回值。

    Returns
    -------
    bool
        宽度达标且宽高比落在配置区间内时为 True。
    """
    settings = config["fetch"]
    if width < int(settings["poster_min_width"]) or height <= 0:
        return False
    aspect = width / height
    return float(settings["poster_aspect_min"]) <= aspect <= float(settings["poster_aspect_max"])


def build_poster_metadata(
    catalog: pd.DataFrame, posters_dir: Path, config: dict[str, Any]
) -> pd.DataFrame:
    """为目录中的每部影片补上海报宽高、字节数与 blurhash。

    Parameters
    ----------
    catalog : pandas.DataFrame
        含 `movieId` 列的影片目录。
    posters_dir : Path
        海报所在目录，文件名为 `{movieId}.jpg`。
    config : dict
        `load_config()` 的返回值。

    Returns
    -------
    pandas.DataFrame
        新增 `poster_width`、`poster_height`、`poster_bytes`、`blurhash` 四列。

    Raises
    ------
    FileNotFoundError
        目录中存在没有对应海报文件的影片。
    """
    components = tuple(config["fetch"]["blurhash_components"])
    widths: list[int] = []
    heights: list[int] = []
    sizes: list[int] = []
    hashes: list[str] = []

    for movie_id in catalog["movieId"]:
        path = posters_dir / f"{movie_id}.jpg"
        if not path.exists():
            raise FileNotFoundError(f"影片 {movie_id} 缺少海报文件 {path}")
        with Image.open(path) as image:
            width, height = image.size
        widths.append(int(width))
        heights.append(int(height))
        sizes.append(path.stat().st_size)
        hashes.append(compute_blurhash(path, components))

    enriched = catalog.copy()
    enriched["poster_width"] = widths
    enriched["poster_height"] = heights
    enriched["poster_bytes"] = sizes
    enriched["blurhash"] = hashes
    logger.info(
        "海报元数据完成：%d 张，合计 %.1f MB，中位尺寸 %dx%d",
        len(enriched),
        sum(sizes) / (1 << 20),
        int(pd.Series(widths).median()),
        int(pd.Series(heights).median()),
    )
    return enriched
