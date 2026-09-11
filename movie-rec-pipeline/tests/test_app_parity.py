# tests/test_app_parity.py
"""真实模型与 App 导出资源的跨语言回归，可由 unittest 重复执行。"""

from __future__ import annotations

import json
from copy import deepcopy
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

from src.config import PIPELINE_ROOT, load_config
from src.evaluation.metrics import evaluate, item_popularity
from src.evaluation.protocol import Split
from src.evaluation.runner import CONFIGURATIONS, evaluate_cold_start, generate_recommendations
from src.export.to_app_assets import export_stats
from src.models.bundle import load_bundle
from src.models.hybrid import (
    build_context, component_scores, dynamic_weights, hybrid_scores,
)


class AppParityTests(unittest.TestCase):
    """导出保留五位小数；分项容许量化误差，Top20 顺序必须一致。"""

    def test_real_catalog_recommendations_match_python(self):
        node = os.environ.get("NODE_BINARY") or shutil.which("node")
        self.assertIsNotNone(node, "跨语言测试需要 Node 和 App npm dependencies")
        config = load_config()
        bundle = load_bundle(Path(config["paths"]["cache_dir"]))
        context = build_context(
            bundle.item_cf, bundle.svd, bundle.popularity, bundle.content.vectors,
            bundle.popularity.global_mean, config["item_cf"]["cf_neutral_rating"],
        )
        requests = [
            {"ratings": [[int(movie_id), index % 5 + 1]
                         for index, movie_id in enumerate(bundle.item_ids[:size])],
             "lambda": value}
            for size in (0, 1, 3, 5, 20, 50, 600, 616) for value in (0.5, 0.75, 1.0)
        ]
        completed = subprocess.run(
            [node, str(PIPELINE_ROOT / "tests" / "app_recommendations.cjs")],
            cwd=PIPELINE_ROOT.parent / "movie-rec-app", input=json.dumps(requests),
            text=True, capture_output=True, check=True, timeout=60,
        )
        results = json.loads(completed.stdout)
        for request, actual in zip(requests, results, strict=True):
            with self.subTest(history=len(request["ratings"]), lambda_=request["lambda"]):
                self.compare_case(context, config, request, actual)

    def test_nondefault_exported_parameters_match_python(self):
        node = os.environ.get("NODE_BINARY") or shutil.which("node")
        config = load_config()
        bundle = load_bundle(Path(config["paths"]["cache_dir"]))
        stats = json.loads((Path(config["paths"]["app_assets_dir"]) / "stats.json").read_text())
        for pool, neutral in ((7, 2.75), (31, 4.25)):
            with self.subTest(pool=pool, neutral=neutral), tempfile.TemporaryDirectory() as directory:
                custom = deepcopy(config)
                custom["recommender"]["mmr_pool_size"] = pool
                custom["item_cf"]["cf_neutral_rating"] = neutral
                path = export_stats(bundle.item_ids, np.array(stats["popularity"]),
                                    stats["labels"], custom, Path(directory))
                exported = json.loads(path.read_text())["recommender"]
                self.assertEqual(exported.get("mmrPoolSize"), pool)
                self.assertEqual(exported.get("cfNeutralRating"), neutral)
                context = build_context(bundle.item_cf, bundle.svd, bundle.popularity,
                                        bundle.content.vectors, bundle.popularity.global_mean, neutral)
                requests = [{"ratings": [[int(movie_id), index % 5 + 1]
                                         for index, movie_id in enumerate(bundle.item_ids[:50])],
                             "lambda": value} for value in (0.5, 0.75, 1.0)]
                completed = subprocess.run(
                    [node, str(PIPELINE_ROOT / "tests" / "app_recommendations.cjs")],
                    cwd=PIPELINE_ROOT.parent / "movie-rec-app",
                    input=json.dumps({"requests": requests, "statsPath": str(path)}),
                    text=True, capture_output=True, check=True, timeout=60,
                )
                for request, actual in zip(requests, json.loads(completed.stdout), strict=True):
                    self.compare_case(context, custom, request, actual)

    def test_catalog_rejects_missing_or_invalid_runtime_parameters(self):
        node = os.environ.get("NODE_BINARY") or shutil.which("node")
        config = load_config()
        original = json.loads((Path(config["paths"]["app_assets_dir"]) / "stats.json").read_text())
        for key, value in (("mmrPoolSize", None), ("mmrPoolSize", 0),
                           ("cfNeutralRating", None), ("cfNeutralRating", 1e300)):
            with self.subTest(key=key, value=value), tempfile.TemporaryDirectory() as directory:
                stats = deepcopy(original)
                stats["recommender"] = {**stats["recommender"], "mmrPoolSize": 200,
                                         "cfNeutralRating": 3.5}
                if value is None:
                    stats["recommender"].pop(key)
                else:
                    stats["recommender"][key] = value
                path = Path(directory) / "stats.json"
                path.write_text(json.dumps(stats))
                completed = subprocess.run(
                    [node, str(PIPELINE_ROOT / "tests" / "app_recommendations.cjs")],
                    cwd=PIPELINE_ROOT.parent / "movie-rec-app",
                    input=json.dumps({"requests": [], "statsPath": str(path)}),
                    text=True, capture_output=True, timeout=60,
                )
                self.assertNotEqual(completed.returncode, 0)
                self.assertIn(f"stats.json.recommender.{key}", completed.stderr)

    def test_cold_start_entry_matches_app_with_nondefault_parameters(self):
        config = load_config()
        bundle = load_bundle(Path(config["paths"]["cache_dir"]))
        stats = json.loads((Path(config["paths"]["app_assets_dir"]) / "stats.json").read_text())
        for pool, neutral in ((7, 2.75), (31, 4.25)):
            for lambda_ in (0.5, 0.75, 1.0):
                with self.subTest(pool=pool, neutral=neutral, lambda_=lambda_):
                    custom = deepcopy(config)
                    custom["recommender"] = {**custom["recommender"], "mmr_pool_size": pool,
                                              "mmr_lambda": lambda_}
                    custom["item_cf"]["cf_neutral_rating"] = neutral
                    custom["evaluation"] = {**custom["evaluation"], "primary_k": 20,
                                             "cold_start_history_sizes": [0, 1, 50]}
                    self.compare_cold_start_entry(bundle, custom, stats)

    def compare_cold_start_entry(self, bundle, config, stats):
        ratings = [[int(movie_id), index % 5 + 1]
                   for index, movie_id in enumerate(bundle.item_ids[:50])]
        train = pd.DataFrame([(1, movie_id, rating, index)
                              for index, (movie_id, rating) in enumerate(ratings)],
                             columns=["userId", "movieId", "rating", "timestamp"])
        split = Split(train, {1: frozenset(map(int, bundle.item_ids[50:60]))}, bundle.item_ids)
        requests = [{"ratings": ratings[:size], "lambda": config["recommender"]["mmr_lambda"]}
                    for size in config["evaluation"]["cold_start_history_sizes"]]
        with tempfile.TemporaryDirectory() as directory:
            path = export_stats(bundle.item_ids, np.array(stats["popularity"]),
                                stats["labels"], config, Path(directory))
            completed = subprocess.run(
                [os.environ.get("NODE_BINARY") or shutil.which("node"),
                 str(PIPELINE_ROOT / "tests" / "app_recommendations.cjs")],
                cwd=PIPELINE_ROOT.parent / "movie-rec-app",
                input=json.dumps({"requests": requests, "statsPath": str(path)}),
                text=True, capture_output=True, check=True, timeout=60,
            )
        # Spy only on the metric boundary: all ranking, history truncation, and scoring run normally.
        with patch("src.evaluation.runner.evaluate", wraps=evaluate) as measured:
            table = evaluate_cold_start(split, bundle, config)
        counts = dict(zip(map(int, bundle.item_ids), map(int, bundle.popularity.interaction_counts)))
        popularity = item_popularity(counts, sum(counts.values()))
        for index, actual in enumerate(json.loads(completed.stdout)):
            expected = {1: [row["movieId"] for row in actual]}
            call = measured.call_args_list[index * len(CONFIGURATIONS) + CONFIGURATIONS.index("Hybrid")]
            self.assertEqual(call.args[0], expected)
            metrics = evaluate(expected, split.test_relevant, k=20,
                               catalog_size=len(bundle.item_ids), popularity=popularity)
            row = table[table.configuration == "Hybrid"].iloc[index]
            for name, value in metrics.as_dict().items():
                self.assertAlmostEqual(row[name], value)

    def compare_case(self, context, config, request, actual):
        ratings = dict(request["ratings"])
        components = component_scores(context, ratings)
        weights = dynamic_weights(len(ratings), config["recommender"]["weight_transition_n"])
        scores = hybrid_scores(components, weights)
        runtime = {**config, "recommender": {**config["recommender"], "mmr_lambda": request["lambda"]}}
        expected = generate_recommendations("Hybrid", context, {1: ratings}, runtime, list_length=20)[1]
        self.assertEqual([row["movieId"] for row in actual], expected)
        ranked = [context.index_of[movie_id] for movie_id in expected]
        for item, row in zip(actual, ranked, strict=True):
            self.assertAlmostEqual(item["score"], float(scores[row]), delta=1e-4)
            for name, values in components.items():
                self.assertAlmostEqual(item["components"][name], float(values[row]), delta=1e-4)


if __name__ == "__main__":
    unittest.main()
