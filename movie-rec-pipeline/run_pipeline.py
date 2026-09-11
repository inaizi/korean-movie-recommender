# run_pipeline.py
"""离线管线入口。

阶段：

- `data`  —— 下载数据集、构建候选池、抓取韩语元数据与海报、定稿选片
- `train` —— 训练 ItemCF / SVD / 热度 / 内容向量，产物落 `cache/models.npz`
- `eval`  —— 离线评估 Popularity / ItemCF / SVD / Hybrid 四组配置
- `export`—— 导出 App 静态资源与 `posterMap.ts`

用法::

    python run_pipeline.py --stage data
    python run_pipeline.py --stage data,train
    python run_pipeline.py                  # 全部阶段
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from PIL import Image

from src.config import PIPELINE_ROOT, ensure_dirs, load_config
from src.data.download import ensure_dataset
from src.data.genre_map import korean_genre_order
from src.data.kowiki_client import download_posters, fetch_kowiki_pages
from src.data.poster_meta import build_poster_metadata, is_usable_poster
from src.data.select_movies import build_candidate_pool, finalise_selection
from src.data.wikidata_client import fetch_wikidata_records
from src.evaluation.protocol import Split, load_ratings, temporal_holdout
from src.evaluation.cache import (
    TRAINING_MANIFEST, save_split_manifest, save_training_manifest,
    split_cache_matches, training_fingerprint, validate_training_cache,
)
from src.evaluation.runner import (
    evaluate_cold_start,
    run_evaluation,
    sweep_mmr_lambda,
)
from src.export.to_app_assets import (
    export_content_vectors,
    export_movies,
    export_neighbors,
    export_poster_map,
    export_stats,
    export_svd,
)
from src.features.content_vector import build_content_vectors
from src.models.bundle import ModelBundle, load_bundle, save_bundle
from src.models.item_cf import fit_item_cf
from src.models.popularity import fit_popularity, normalised_scores
from src.models.svd import fit_svd

logger = logging.getLogger("pipeline")

STAGES = ("data", "train", "eval", "export")
CATALOG_FILENAME = "catalog.json"
SPLIT_FILENAME = "split.npz"
TRAIN_FILENAME = "train.parquet"


def _configure_logging(config: dict[str, Any]) -> None:
    log_path = Path(config["paths"]["logs_dir"]) / "pipeline.log"
    handlers: list[logging.Handler] = [
        logging.StreamHandler(sys.stdout),
        logging.FileHandler(log_path, encoding="utf-8"),
    ]
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s | %(message)s",
        handlers=handlers,
        force=True,
    )


def _progress(label: str):
    """构造一个按批打点的进度回调。"""

    def report(done: int, total: int) -> None:
        if total <= 0:
            return
        if done == total or done % max(1, total // 20) == 0:
            logger.info("%s %d/%d (%.0f%%)", label, done, total, 100 * done / total)

    return report


def stage_data(config: dict[str, Any]) -> pd.DataFrame:
    """执行数据阶段，返回定稿后的影片目录。"""
    ensure_dataset(config)
    pool = build_candidate_pool(config)

    logger.info("抓取 Wikidata 韩语元数据（%d 部候选）", len(pool))
    wikidata = asyncio.run(
        fetch_wikidata_records(
            pool["imdb_id"].tolist(), config, progress=_progress("wikidata")
        )
    )
    pool["ko_title"] = pool["imdb_id"].map(
        lambda imdb: getattr(wikidata.get(imdb), "ko_title", None)
    )
    pool["ko_article"] = pool["imdb_id"].map(
        lambda imdb: getattr(wikidata.get(imdb), "ko_article", None)
    )
    pool["directors"] = pool["imdb_id"].map(
        lambda imdb: list(getattr(wikidata.get(imdb), "directors", ()) or ())
    )
    pool["cast"] = pool["imdb_id"].map(
        lambda imdb: list(getattr(wikidata.get(imdb), "cast", ()) or ())
    )
    pool["runtime_minutes"] = pool["imdb_id"].map(
        lambda imdb: getattr(wikidata.get(imdb), "runtime_minutes", None)
    )
    pool["release_year"] = pool["imdb_id"].map(
        lambda imdb: getattr(wikidata.get(imdb), "release_year", None)
    )
    pool["year"] = pool["release_year"].fillna(pool["year"])

    with_article = pool[pool["ko_title"].notna() & pool["ko_article"].notna()].copy()
    logger.info(
        "有韩语标题且有韩语条目 %d/%d (%.0f%%)",
        len(with_article), len(pool), 100 * len(with_article) / max(1, len(pool)),
    )

    logger.info("抓取韩语维基简介与海报链接")
    pages = asyncio.run(
        fetch_kowiki_pages(
            with_article["ko_article"].tolist(), config, progress=_progress("kowiki")
        )
    )
    min_chars = int(config["fetch"]["min_overview_chars"])
    with_article["overview"] = with_article["ko_article"].map(
        lambda title: (getattr(pages.get(title), "extract", "") or "").strip()
    )
    with_article["thumbnail_url"] = with_article["ko_article"].map(
        lambda title: getattr(pages.get(title), "thumbnail_url", None)
    )
    with_content = with_article[
        (with_article["overview"].str.len() >= min_chars)
        & with_article["thumbnail_url"].notna()
    ].copy()
    logger.info(
        "简介与海报链接齐全 %d/%d (%.0f%%)",
        len(with_content), len(pool), 100 * len(with_content) / max(1, len(pool)),
    )

    posters_dir = Path(config["paths"]["app_posters_dir"])
    posters_dir.mkdir(parents=True, exist_ok=True)
    jobs = [
        (str(row.movieId), row.thumbnail_url)
        for row in with_content.itertuples(index=False)
    ]
    logger.info("下载海报 %d 张 → %s", len(jobs), posters_dir)
    poster_results = asyncio.run(
        download_posters(jobs, posters_dir, config, progress=_progress("poster"))
    )
    fetched = {
        int(key): result for key, result in poster_results.items() if result.path is not None
    }
    downloaded = {
        movie_id
        for movie_id, result in fetched.items()
        if is_usable_poster(int(result.width or 0), int(result.height or 0), config)
    }
    rejected = set(fetched) - downloaded
    for movie_id in rejected:
        (posters_dir / f"{movie_id}.jpg").unlink(missing_ok=True)
    logger.info(
        "海报下载成功 %d/%d，形状达标 %d（剔除非海报图 %d 张）",
        len(fetched), len(jobs), len(downloaded), len(rejected),
    )

    catalog = finalise_selection(with_content, downloaded, config)
    catalog = build_poster_metadata(catalog, posters_dir, config)

    _write_catalog(catalog, config)
    _prune_unused_posters(catalog, posters_dir)
    return catalog


def _write_catalog(catalog: pd.DataFrame, config: dict[str, Any]) -> Path:
    """把定稿目录写到缓存目录，供后续阶段读取。"""
    path = Path(config["paths"]["cache_dir"]) / CATALOG_FILENAME
    records = json.loads(catalog.to_json(orient="records", force_ascii=False))
    path.write_text(
        json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    logger.info("影片目录写入 %s（%d 部）", path, len(catalog))
    return path


def load_catalog(config: dict[str, Any]) -> pd.DataFrame:
    """读取数据阶段产出的影片目录。

    Notes
    -----
    用 `json.loads` 而非 `pd.read_json` 构造，避免后者对字符串列做日期与数值推断，
    把韩语标题或 blurhash 串改写成别的类型。
    """
    path = Path(config["paths"]["cache_dir"]) / CATALOG_FILENAME
    if not path.exists():
        raise FileNotFoundError(f"未找到影片目录 {path}，请先跑 --stage data")
    records = json.loads(path.read_text(encoding="utf-8"))
    return pd.DataFrame.from_records(records)


def stage_cached_data(config: dict[str, Any]) -> pd.DataFrame:
    """显式复用定稿目录；逐张解码并检查尺寸，避免重抓已经淘汰的候选图。

    此模式保持定稿选片不变；调整选片配置或更新元数据时应运行普通 data 阶段。
    """
    catalog = load_catalog(config)
    selection = config["selection"]
    if not int(selection["fallback_movie_count"]) <= len(catalog) <= int(selection["target_movie_count"]):
        raise ValueError("缓存目录数量不满足选片范围，请运行不带 --reuse-data 的 data 阶段")
    if catalog["movieId"].duplicated().any():
        raise ValueError("缓存目录含重复 movieId")
    posters_dir = Path(config["paths"]["app_posters_dir"])
    for row in catalog.itertuples(index=False):
        path = posters_dir / f"{row.movieId}.jpg"
        with Image.open(path) as poster:
            poster.load()
            width, height = poster.size
        if (width, height) != (row.poster_width, row.poster_height) or not is_usable_poster(width, height, config):
            raise ValueError(f"缓存海报尺寸不匹配或不满足筛选规则: {path.name}")
    _prune_unused_posters(catalog, posters_dir)
    logger.info("复用已验证定稿目录：%d 部影片与海报，无元数据或海报网络请求", len(catalog))
    return catalog


def _prune_unused_posters(catalog: pd.DataFrame, posters_dir: Path) -> None:
    """删除未入选影片的海报，避免它们被打进 App。"""
    keep = {f"{movie_id}.jpg" for movie_id in catalog["movieId"]}
    removed = 0
    for path in posters_dir.glob("*.jpg"):
        if path.name not in keep:
            path.unlink()
            removed += 1
    if removed:
        logger.info("清理未入选海报 %d 张", removed)


def _split_path(config: dict[str, Any]) -> Path:
    return Path(config["paths"]["cache_dir"]) / SPLIT_FILENAME


def _prepare_split(
    config: dict[str, Any], catalog: pd.DataFrame,
    fingerprint: dict[str, Any] | None = None, *, write_train: bool = True,
) -> Split:
    """由当前配置重建切分；只改评估采样时保留已验证的训练文件。"""
    fingerprint = fingerprint or training_fingerprint(config, catalog)
    item_ids = np.sort(catalog["movieId"].to_numpy(dtype="int32"))
    ratings = load_ratings(config, item_ids)
    split = temporal_holdout(ratings, item_ids, config)
    path = _split_path(config)
    np.savez_compressed(
        path,
        user_ids=np.fromiter(split.test_relevant.keys(), dtype="int64"),
        relevant_counts=np.fromiter(
            (len(items) for items in split.test_relevant.values()), dtype="int64"
        ),
        relevant_flat=np.fromiter(
            (item for items in split.test_relevant.values() for item in items),
            dtype="int32",
        ),
    )
    if write_train:
        split.train.to_parquet(Path(config["paths"]["cache_dir"]) / TRAIN_FILENAME)
    save_split_manifest(config, fingerprint)
    logger.info("切分缓存写入 %s", path)
    return split


def _load_split(config: dict[str, Any], catalog: pd.DataFrame) -> Split:
    """先验证模型与训练来源；评估采样变化或切分损坏时重建测试目标。"""
    fingerprint = validate_training_cache(config, catalog)
    path = _split_path(config)
    train_path = Path(config["paths"]["cache_dir"]) / TRAIN_FILENAME
    if not split_cache_matches(config, fingerprint):
        logger.info("评估采样已改变或切分缓存无效，重建测试目标（保留已验证模型）")
        return _prepare_split(config, catalog, fingerprint, write_train=False)
    with np.load(path) as data:
        offsets = np.concatenate([[0], np.cumsum(data["relevant_counts"])])
        flat = data["relevant_flat"]
        relevant = {
            int(user_id): frozenset(int(value) for value in flat[offsets[i]:offsets[i + 1]])
            for i, user_id in enumerate(data["user_ids"])
        }
    return Split(
        train=pd.read_parquet(train_path),
        test_relevant=relevant,
        item_ids=np.sort(catalog["movieId"].to_numpy(dtype="int32")),
    )


def stage_train(config: dict[str, Any]) -> ModelBundle:
    """训练四个模型并落盘。"""
    catalog = load_catalog(config)
    fingerprint = training_fingerprint(config, catalog)
    (Path(config["paths"]["cache_dir"]) / TRAINING_MANIFEST).unlink(missing_ok=True)
    split = _prepare_split(config, catalog, fingerprint)
    item_ids = split.item_ids

    logger.info("训练 ItemCF")
    item_cf = fit_item_cf(split.train, item_ids, config)
    logger.info("训练 SVD")
    svd = fit_svd(split.train, item_ids, config)
    logger.info("统计热度")
    popularity = fit_popularity(split.train, item_ids, config)
    logger.info("构造内容向量")
    ordered = catalog.set_index("movieId").loc[item_ids].reset_index()
    content = build_content_vectors(ordered, config)

    bundle = ModelBundle(
        item_ids=item_ids,
        item_cf=item_cf,
        svd=svd,
        popularity=popularity,
        content=content,
    )
    save_bundle(bundle, Path(config["paths"]["cache_dir"]))
    save_training_manifest(config, fingerprint)
    logger.info("训练阶段完成")
    return bundle


def stage_eval(config: dict[str, Any]) -> pd.DataFrame:
    """跑四组配置的离线评估，结果写 `results/evaluation.csv`。"""
    catalog = load_catalog(config)
    split = _load_split(config, catalog)
    bundle = load_bundle(Path(config["paths"]["cache_dir"]))
    table = run_evaluation(split, bundle, config)

    results_dir = Path(config["paths"]["results_dir"])
    results_path = results_dir / "evaluation.csv"
    table.to_csv(results_path, index=False, encoding="utf-8")
    logger.info("评估结果写入 %s", results_path)

    sweep = sweep_mmr_lambda(split, bundle, config)
    sweep_path = results_dir / "lambda_sweep.csv"
    sweep.to_csv(sweep_path, index=False, encoding="utf-8")
    logger.info("λ 扫描结果写入 %s", sweep_path)

    cold = evaluate_cold_start(split, bundle, config)
    cold_path = results_dir / "cold_start.csv"
    cold.to_csv(cold_path, index=False, encoding="utf-8")
    logger.info("冷启动评估写入 %s", cold_path)
    return table


def stage_export(config: dict[str, Any]) -> None:
    """导出 App 静态资源。"""
    catalog = load_catalog(config)
    validate_training_cache(config, catalog)
    bundle = load_bundle(Path(config["paths"]["cache_dir"]))
    output_dir = Path(config["paths"]["app_assets_dir"])
    ordered = catalog.set_index("movieId").loc[bundle.item_ids].reset_index()

    export_movies(ordered, bundle.content.genre_labels, output_dir)
    export_neighbors(
        bundle.item_ids, bundle.item_cf.neighbor_ids, bundle.item_cf.neighbor_sims,
        output_dir,
    )
    export_svd(
        bundle.item_ids, bundle.svd.item_factors, bundle.svd.item_bias,
        bundle.svd.global_mean, output_dir,
    )
    export_content_vectors(
        bundle.item_ids, bundle.content.vectors, bundle.content.block_slices, output_dir
    )
    export_stats(
        bundle.item_ids,
        normalised_scores(bundle.popularity),
        {
            "genresEn": list(bundle.content.genre_labels),
            "genresKo": list(korean_genre_order(config)),
            "decades": list(bundle.content.decade_labels),
            "people": list(bundle.content.people_labels),
        },
        config,
        output_dir,
    )
    export_poster_map(
        [int(value) for value in bundle.item_ids],
        Path(config["paths"]["app_poster_map"]),
    )
    total = sum(path.stat().st_size for path in output_dir.glob("*.json"))
    logger.info("导出阶段完成，JSON 合计 %.1f MB", total / (1 << 20))


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="韩语电影推荐 App 离线管线")
    parser.add_argument(
        "--stage",
        default=",".join(STAGES),
        help=f"要执行的阶段，逗号分隔。可选：{'/'.join(STAGES)}",
    )
    parser.add_argument(
        "--reuse-data", action="store_true",
        help="data 阶段校验并复用定稿 catalog.json 和海报；更新选片时不要使用",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    requested = [name.strip() for name in args.stage.split(",") if name.strip()]
    unknown = [name for name in requested if name not in STAGES]
    if unknown:
        raise SystemExit(f"未知阶段 {unknown}，可选：{list(STAGES)}")

    config = load_config()
    ensure_dirs(config)
    _configure_logging(config)
    logger.info("管线根目录 %s，执行阶段 %s", PIPELINE_ROOT, requested)

    if "data" in requested:
        catalog = stage_cached_data(config) if args.reuse_data else stage_data(config)
        logger.info("数据阶段完成，入选 %d 部", len(catalog))

    if "train" in requested:
        stage_train(config)
    if "eval" in requested:
        stage_eval(config)
    if "export" in requested:
        stage_export(config)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
