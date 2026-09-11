# verify_assets.py
"""导出资产的完整性校验。

跑完 `run_pipeline.py` 之后执行，逐项检查 App 端要用的静态资源是否自洽：
条目数一致、必填字段非空、韩语字段确实是韩文、海报文件齐全且可解码、
数值矩阵形状与目录对齐、邻居表不含自引用。

用法::

    python verify_assets.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from src.config import load_config
from src.data.poster_meta import is_usable_poster

HANGUL = re.compile(r"[가-힣]")


class Check:
    """收集校验结果。"""

    def __init__(self) -> None:
        self.failures: list[str] = []
        self.passed = 0

    def expect(self, condition: bool, message: str) -> None:
        if condition:
            self.passed += 1
        else:
            self.failures.append(message)

    def report(self) -> int:
        total = self.passed + len(self.failures)
        if self.failures:
            print(f"\n校验未通过：{len(self.failures)}/{total} 项失败")
            for failure in self.failures:
                print(f"  ✗ {failure}")
            return 1
        print(f"\n校验通过：{total}/{total} 项")
        return 0


def main() -> int:
    config = load_config()
    assets = Path(config["paths"]["app_assets_dir"])
    posters = Path(config["paths"]["app_posters_dir"])
    check = Check()

    movies = json.loads((assets / "movies.json").read_text(encoding="utf-8"))
    neighbors = json.loads((assets / "neighbors.json").read_text(encoding="utf-8"))
    svd = json.loads((assets / "svd_factors.json").read_text(encoding="utf-8"))
    content = json.loads((assets / "content_vectors.json").read_text(encoding="utf-8"))
    stats = json.loads((assets / "stats.json").read_text(encoding="utf-8"))

    count = len(movies)
    print(f"影片数 {count}")
    ids = [movie["id"] for movie in movies]

    check.expect(count >= int(config["selection"]["fallback_movie_count"]),
                 f"影片数 {count} 低于下限 {config['selection']['fallback_movie_count']}")
    check.expect(len(set(ids)) == count, "movies.json 存在重复 id")

    for name, payload in (("neighbors", neighbors), ("svd", svd), ("content", content),
                          ("stats", stats)):
        check.expect(payload["itemIds"] == sorted(ids),
                     f"{name}.itemIds 与 movies.json 的 id 集合不一致")

    # 字段完整性
    for movie in movies:
        label = f"影片 {movie['id']}"
        # 韩语维基对 `E.T.`、`300`、`1917` 这类影片保留原标题，因此标题只要求非空；
        # 语言要求落在简介上。
        check.expect(bool(movie["title"]), f"{label} 标题为空")
        check.expect(len(movie["overview"]) >= int(config["fetch"]["min_overview_chars"]),
                     f"{label} 简介过短")
        check.expect(HANGUL.search(movie["overview"]) is not None,
                     f"{label} 简介不含韩文")
        check.expect(bool(movie["genres"]), f"{label} 无类型")
        check.expect(bool(movie["blurhash"]), f"{label} 无 blurhash")
        check.expect(movie["ratingCount"] > 0, f"{label} 评分数为 0")

    # 海报文件
    files = {int(path.stem) for path in posters.glob("*.jpg")}
    check.expect(files == set(ids), f"海报文件与目录不一致：多 {len(files - set(ids))}，缺 {len(set(ids) - files)}")
    total_bytes = 0
    for movie in movies:
        path = posters / f"{movie['id']}.jpg"
        if not path.exists():
            check.failures.append(f"影片 {movie['id']} 缺海报文件")
            continue
        size = path.stat().st_size
        total_bytes += size
        check.expect(size > 0, f"影片 {movie['id']} 海报为 0 字节")
        with Image.open(path) as image:
            width, height = image.size
        check.expect(is_usable_poster(width, height, config),
                     f"影片 {movie['id']} 海报形状不合格 {width}x{height}")
        check.expect((width, height) == (movie["posterWidth"], movie["posterHeight"]),
                     f"影片 {movie['id']} 海报尺寸与元数据不符")
    print(f"海报合计 {total_bytes / (1 << 20):.1f} MB")

    # 数值矩阵
    factors = np.array(svd["itemFactors"], dtype="float32")
    vectors = np.array(content["vectors"], dtype="float32")
    check.expect(factors.shape == (count, svd["nFactors"]),
                 f"SVD 隐向量形状 {factors.shape} 应为 ({count}, {svd['nFactors']})")
    check.expect(vectors.shape == (count, content["dims"]),
                 f"内容向量形状 {vectors.shape} 应为 ({count}, {content['dims']})")
    check.expect(np.isfinite(factors).all(), "SVD 隐向量含 NaN 或 Inf")
    check.expect(np.isfinite(vectors).all(), "内容向量含 NaN 或 Inf")
    norms = np.linalg.norm(vectors, axis=1)
    check.expect(bool(np.all((norms < 1e-6) | (np.abs(norms - 1.0) < 1e-3))),
                 "内容向量存在未归一化的行")

    # 邻居表
    neighbor_ids = np.array(neighbors["neighborIds"], dtype="int64")
    neighbor_sims = np.array(neighbors["neighborSims"], dtype="float32")
    sorted_ids = np.array(sorted(ids), dtype="int64")
    check.expect(neighbor_ids.shape == neighbor_sims.shape,
                 "邻居 id 与相似度形状不一致")
    for row, movie_id in enumerate(sorted_ids):
        valid = neighbor_ids[row] >= 0
        row_ids = neighbor_ids[row][valid]
        check.expect(movie_id not in row_ids, f"影片 {movie_id} 的邻居表含自身")
        check.expect(bool(np.all(np.isin(row_ids, sorted_ids))),
                     f"影片 {movie_id} 的邻居表含目录外物品")
        sims = neighbor_sims[row][valid]
        check.expect(bool(np.all(np.diff(sims) <= 1e-6)),
                     f"影片 {movie_id} 的邻居未按相似度降序")

    # 海报映射
    poster_map = Path(config["paths"]["app_poster_map"]).read_text(encoding="utf-8")
    mapped = set(int(value) for value in re.findall(r"^\s*(\d+): require\(", poster_map, re.M))
    check.expect(mapped == set(ids),
                 f"posterMap.ts 映射与目录不一致：多 {len(mapped - set(ids))}，缺 {len(set(ids) - mapped)}")

    json_bytes = sum(path.stat().st_size for path in assets.glob("*.json"))
    print(f"JSON 合计 {json_bytes / (1 << 20):.2f} MB")
    check.expect(json_bytes < 6 * (1 << 20), "导出 JSON 超过 6MB 预算")

    return check.report()


if __name__ == "__main__":
    sys.exit(main())
