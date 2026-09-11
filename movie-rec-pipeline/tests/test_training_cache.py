# tests/test_training_cache.py
"""缓存只能复用同一数据、目录与训练配置；评估采样变化必须即时生效。"""

from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

import pandas as pd

from run_pipeline import _load_split, _prepare_split, stage_export
from src.config import load_config
from src.evaluation.cache import save_training_manifest, training_fingerprint


class TrainingCacheTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.config = deepcopy(load_config())
        self.config["paths"] = {**self.config["paths"], "cache_dir": self.root,
                                "movielens_dir": self.root}
        self.config["evaluation"] = {**self.config["evaluation"], "test_ratio": 0.4,
                                     "min_test_interactions": 1, "max_eval_users": 5}
        self.catalog = pd.DataFrame({"movieId": [10, 20, 30, 40, 50],
                                     "overview": ["한국 영화"] * 5})
        self.catalog.to_json(self.root / "catalog.json", orient="records")
        ratings = pd.DataFrame([(user, movie, 5, order)
                                for user in range(1, 6)
                                for order, movie in enumerate(self.catalog.movieId)],
                               columns=["userId", "movieId", "rating", "timestamp"])
        ratings.to_csv(self.root / "ratings.csv", index=False)
        _prepare_split(self.config, self.catalog)
        # Small stand-ins: manifest validation must detect swapped model files before loading them.
        (self.root / "models.npz").write_bytes(b"trained model")
        (self.root / "model_labels.json").write_text("{}")
        save_training_manifest(self.config, training_fingerprint(self.config, self.catalog))

    def test_matching_cache_preserves_training_and_test_users(self):
        split = _load_split(self.config, self.catalog)
        self.assertEqual(len(split.train), 15)
        self.assertEqual(set(split.test_relevant), {1, 2, 3, 4, 5})

    def test_sampling_changes_rebuild_targets_without_replacing_training(self):
        original = (self.root / "train.parquet").read_bytes()
        changed = deepcopy(self.config)
        changed["evaluation"]["max_eval_users"] = 1
        first = _load_split(changed, self.catalog)
        self.assertEqual(len(first.test_relevant), 1)
        self.assertEqual(first.test_relevant, _load_split(changed, self.catalog).test_relevant)
        changed["evaluation"]["random_state"] = 0
        self.assertNotEqual(first.test_relevant, _load_split(changed, self.catalog).test_relevant)
        changed["evaluation"]["min_test_interactions"] = 999
        self.assertEqual(_load_split(changed, self.catalog).test_relevant, {})
        self.assertEqual((self.root / "train.parquet").read_bytes(), original)

    def test_changed_training_configuration_requires_retraining(self):
        changes = [("evaluation", "test_ratio", 0.2), ("svd", "n_factors", 4),
                   ("item_cf", "implicit_threshold", 3),
                   ("content_vector", "text_dims", 7)]
        for section, key, value in changes:
            with self.subTest(section=section, key=key):
                changed = deepcopy(self.config)
                changed[section][key] = value
                with self.assertRaisesRegex(ValueError, "--stage train"):
                    _load_split(changed, self.catalog)

    def test_changed_catalog_requires_retraining(self):
        changed = self.catalog.assign(overview="변경된 영화")
        with self.assertRaisesRegex(ValueError, "--stage train"):
            _load_split(self.config, changed)

    def test_changed_genre_dimension_order_requires_retraining(self):
        changed = deepcopy(self.config)
        changed["genres"] = dict(reversed(list(changed["genres"].items())))
        with self.assertRaisesRegex(ValueError, "--stage train"):
            _load_split(changed, self.catalog)

    def test_changed_ratings_require_retraining(self):
        with (self.root / "ratings.csv").open("a") as handle:
            handle.write("6,10,5,20\n")
        with self.assertRaisesRegex(ValueError, "--stage train"):
            _load_split(self.config, self.catalog)

    def test_changed_model_or_train_artifact_is_rejected(self):
        for name in ("models.npz", "model_labels.json", "train.parquet"):
            with self.subTest(name=name):
                path = self.root / name
                original = path.read_bytes()
                path.write_bytes(b"unrelated cache")
                with self.assertRaisesRegex(ValueError, "--stage train"):
                    _load_split(self.config, self.catalog)
                path.write_bytes(original)

    def test_legacy_cache_without_training_manifest_is_rejected(self):
        (self.root / "training_manifest.json").unlink()
        with self.assertRaisesRegex(ValueError, "--stage train"):
            _load_split(self.config, self.catalog)

    def test_export_validates_training_configuration_before_loading_models(self):
        changed = deepcopy(self.config)
        changed["evaluation"]["test_ratio"] = 0.9
        with self.assertRaisesRegex(ValueError, "--stage train"):
            stage_export(changed)

    def test_runtime_parameters_do_not_invalidate_fitted_models(self):
        changed = deepcopy(self.config)
        changed["item_cf"]["cf_neutral_rating"] = 2.75
        changed["recommender"]["mmr_pool_size"] = 7
        self.assertEqual(len(_load_split(changed, self.catalog).test_relevant), 5)

    def test_corrupt_split_is_rebuilt_from_verified_training_sources(self):
        (self.root / "split.npz").write_bytes(b"partial split")
        self.assertEqual(len(_load_split(self.config, self.catalog).test_relevant), 5)


if __name__ == "__main__":
    unittest.main()
