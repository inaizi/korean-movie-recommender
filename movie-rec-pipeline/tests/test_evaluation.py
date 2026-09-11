# tests/test_evaluation.py
"""评估协议回归测试；使用标准库 unittest，不增加测试运行依赖。"""

from __future__ import annotations

import unittest

import numpy as np

from src.evaluation.metrics import evaluate, item_popularity
from src.evaluation.runner import _rank_single
from src.models.hybrid import mmr_rerank


class CandidateSelectionTests(unittest.TestCase):
    """候选不足时仍须严格排除历史，MMR 不得重新引入历史。"""

    def test_history_is_excluded_before_mmr_when_pool_is_larger_than_catalog(self):
        scores = np.array([1.0, 0.8, 0.6, 0.4], dtype=np.float32)
        excluded = np.array([0, 1, 2])
        pool = _rank_single(scores, excluded, list_length=200)
        ranked = mmr_rerank(scores, pool, np.zeros((4, 4)), 0.75, top_n=3)
        self.assertEqual(ranked, [3])
        np.testing.assert_array_equal(scores, [1.0, np.float32(0.8), np.float32(0.6), np.float32(0.4)])

    def test_no_eligible_candidates_returns_empty(self):
        result = _rank_single(np.ones(3), np.arange(3), list_length=10)
        self.assertEqual(result.size, 0)

    def test_empty_catalog_and_zero_limit_return_empty(self):
        self.assertEqual(_rank_single(np.array([]), np.array([]), 10).size, 0)
        self.assertEqual(_rank_single(np.ones(3), np.array([], dtype=int), 0).size, 0)

    def test_ties_follow_catalog_order_like_the_app(self):
        result = _rank_single(np.ones(10), np.array([0, 3]), list_length=4)
        np.testing.assert_array_equal(result, [1, 2, 4, 5])


class EmptyRecommendationTests(unittest.TestCase):
    """没有推荐的用户仍属于固定评估用户集合，准确性计零。"""

    def test_empty_user_counts_as_zero_accuracy(self):
        result = evaluate(
            {1: [10], 2: []}, {1: frozenset([10]), 2: frozenset([20])},
            k=1, catalog_size=2, popularity={10: 0.5, 20: 0.5},
        )
        self.assertEqual(result.evaluated_users, 2)
        self.assertEqual((result.precision, result.recall, result.ndcg), (0.5, 0.5, 0.5))
        self.assertEqual(result.coverage, 0.5)
        self.assertEqual(result.novelty, 1.0)

    def test_all_empty_recommendations_have_zero_metrics(self):
        result = evaluate(
            {}, {1: frozenset([10])}, k=10, catalog_size=2, popularity={10: 0.5},
        )
        self.assertEqual(result.evaluated_users, 1)
        self.assertEqual((result.precision, result.recall, result.ndcg), (0.0, 0.0, 0.0))
        self.assertEqual((result.coverage, result.novelty), (0.0, 0.0))

    def test_no_ground_truth_users_is_an_invalid_evaluation(self):
        with self.assertRaises(ValueError):
            evaluate({}, {}, k=10, catalog_size=2, popularity={})

    def test_metrics_match_a_hand_calculated_ranking(self):
        result = evaluate(
            {1: [10, 30, 20]}, {1: frozenset([10, 20])}, k=3,
            catalog_size=4, popularity={10: 0.5, 20: 0.25, 30: 0.125},
        )
        self.assertAlmostEqual(result.precision, 2 / 3)
        self.assertEqual(result.recall, 1)
        self.assertAlmostEqual(result.ndcg, 1.5 / (1 + 1 / np.log2(3)))
        self.assertEqual((result.coverage, result.novelty), (0.75, 2.0))

    def test_popularity_floor_handles_unseen_items(self):
        self.assertEqual(item_popularity({10: 5, 20: 0}, 10), {10: 0.5, 20: 0.1})


if __name__ == "__main__":
    unittest.main()
