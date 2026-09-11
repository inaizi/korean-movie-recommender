# tests/test_cached_data.py
"""显式复用最终目录时仍检查海报，不把损坏缓存当作成功数据阶段。"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from run_pipeline import stage_cached_data


class CachedDataTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.config = {
            "paths": {"cache_dir": self.root, "app_posters_dir": self.root},
            "selection": {"fallback_movie_count": 1, "target_movie_count": 1},
            "fetch": {"poster_min_width": 80, "poster_aspect_min": 0.5, "poster_aspect_max": 0.8},
        }
        self.records = [{"movieId": 10, "poster_width": 100, "poster_height": 150}]
        (self.root / "catalog.json").write_text(json.dumps(self.records))
        Image.new("RGB", (100, 150)).save(self.root / "10.jpg")

    def test_reuses_valid_catalog_and_removes_unused_posters(self):
        Image.new("RGB", (100, 150)).save(self.root / "20.jpg")
        result = stage_cached_data(self.config)
        self.assertEqual(result.movieId.tolist(), [10])
        self.assertFalse((self.root / "20.jpg").exists())

    def test_corrupt_poster_is_rejected(self):
        (self.root / "10.jpg").write_bytes(b"not an image")
        with self.assertRaises((OSError, ValueError)):
            stage_cached_data(self.config)

    def test_insufficient_catalog_is_rejected(self):
        (self.root / "catalog.json").write_text("[]")
        with self.assertRaises(ValueError):
            stage_cached_data(self.config)


if __name__ == "__main__":
    unittest.main()
