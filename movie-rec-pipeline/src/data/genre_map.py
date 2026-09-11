# src/data/genre_map.py
"""MovieLens 类型标签到韩语的映射。

MovieLens 的 `movies.csv` 用 `|` 分隔的英文类型标签描述影片。本模块把这些标签
翻译成韩语，并给出类型向量的固定维度顺序——该顺序在离线特征构建与 App 端的
类型筛选中共用，因此必须稳定。

`IMAX` 是放映格式而非类型，`(no genres listed)` 是缺失占位，两者都不进入类型向量。
"""

from __future__ import annotations

from typing import Any, Sequence

GENRE_SEPARATOR = "|"


def genre_order(config: dict[str, Any]) -> tuple[str, ...]:
    """类型向量的维度顺序（英文标签），按配置中的书写顺序固定。

    Parameters
    ----------
    config : dict
        `load_config()` 的返回值。

    Returns
    -------
    tuple of str
        长度等于 `config['content_vector']['genre_dims']`。
    """
    order = tuple(config["genres"].keys())
    expected = int(config["content_vector"]["genre_dims"])
    if len(order) != expected:
        raise ValueError(
            f"config.yaml 中 genres 有 {len(order)} 项，"
            f"但 content_vector.genre_dims 写的是 {expected}"
        )
    return order


def genre_index(config: dict[str, Any]) -> dict[str, int]:
    """英文类型标签到向量下标的映射。"""
    return {genre: position for position, genre in enumerate(genre_order(config))}


def parse_genres(raw: str, config: dict[str, Any]) -> tuple[str, ...]:
    """解析 `movies.csv` 的类型字段，剔除排除项。

    Parameters
    ----------
    raw : str
        形如 `"Adventure|Animation|Children|Comedy|Fantasy"` 的原始字段。
    config : dict
        `load_config()` 的返回值。

    Returns
    -------
    tuple of str
        保留下来的英文类型标签，顺序与 `genre_order()` 一致。
    """
    excluded = set(config["genres_excluded"])
    known = genre_index(config)
    present = {
        label
        for label in str(raw).split(GENRE_SEPARATOR)
        if label and label not in excluded and label in known
    }
    return tuple(sorted(present, key=lambda label: known[label]))


def to_korean(genres: Sequence[str], config: dict[str, Any]) -> tuple[str, ...]:
    """把英文类型标签翻译成韩语，顺序保持不变。

    Notes
    -----
    未登记的标签会被丢弃，不抛异常——`parse_genres()` 已经过滤过一轮。
    """
    table = config["genres"]
    return tuple(table[label] for label in genres if label in table)


def korean_genre_order(config: dict[str, Any]) -> tuple[str, ...]:
    """类型向量维度顺序的韩语版本，供 App 端类型筛选按同一顺序渲染。"""
    return to_korean(genre_order(config), config)
