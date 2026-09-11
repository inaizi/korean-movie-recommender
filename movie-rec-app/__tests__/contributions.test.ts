// __tests__/contributions.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contributionShares } from '../src/recommender/contributions';

test('cold start contribution bars exclude scorers with zero weights', () => {
  assert.deepEqual(contributionShares(
    { cf: 1, svd: 1, content: 0, popularity: 0.8 },
    { cf: 0, svd: 0, content: 0.05 / 0.7, popularity: 0.65 / 0.7 },
  ), { cf: 0, svd: 0, content: 0, popularity: 1 });
});
test('contribution shares sum to one and their leader agrees with weighted attribution', () => {
  const values = contributionShares(
    { cf: 0.8, svd: 1, content: 0.4, popularity: 0.9 },
    { cf: 0.4, svd: 0.25, content: 0.25, popularity: 0.1 },
  );
  assert.ok(Math.abs(Object.values(values).reduce((a, b) => a + b, 0) - 1) < 1e-10);
  assert.equal(Object.entries(values).sort((a, b) => b[1] - a[1])[0][0], 'cf');
  assert.deepEqual(contributionShares(
    { cf: 0, svd: NaN, content: -1, popularity: Infinity },
    { cf: 0.4, svd: 0.25, content: 0.25, popularity: 0.1 },
  ), { cf: 0, svd: 0, content: 0, popularity: 0 });
});
