// __tests__/posterPresentation.test.ts
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blurhashAverageColor } from '../src/components/posterColor';
import {
  measuredPosterOrigin, parseDetailOrigin, posterArrivalFrame, posterRouteParams,
} from '../src/components/posterTransition';

const fallback = '#14524A';
const origin = { x: 24, y: 286, width: 120, height: 180 };
const destination = { x: 70, y: 90, width: 240, height: 360 };

test('poster route: measured coordinates survive route strings and reject invalid geometry', () => {
  const params = posterRouteParams(42, origin);
  assert.equal(params.id, 42);
  const route = Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]));
  assert.deepEqual(parseDetailOrigin(route), origin);
  assert.deepEqual(measuredPosterOrigin(-24, -10, 120, 180), { ...origin, x: -24, y: -10 });
  for (const invalid of [0, -1, Infinity, NaN]) {
    assert.equal(measuredPosterOrigin(0, 0, invalid, 180), null);
  }
  assert.equal(parseDetailOrigin({ ...route, posterX: '' }), null);
  assert.equal(parseDetailOrigin({ ...route, posterY: ['12', '24'] }), null);
  assert.equal(parseDetailOrigin({}), null);
  assert.deepEqual(posterRouteParams(42, null), { id: 42 });
});

test('poster arrival: no visible first frame before offset measurement; use window-relative origin', () => {
  const waiting = posterArrivalFrame(origin, null, destination, 0, false);
  assert.equal(waiting.opacity, 0);
  const start = posterArrivalFrame(origin, { x: 10, y: 48 }, destination, 0, false);
  assert.deepEqual(start, { left: 14, top: 238, width: 120, height: 180, opacity: 1 });
  const midpoint = posterArrivalFrame(origin, { x: 10, y: 48 }, destination, 0.5, false);
  assert.deepEqual(midpoint, { left: 42, top: 164, width: 180, height: 270, opacity: 1 });
});

test('poster arrival: reduced motion and missing origins show final layout immediately', () => {
  const final = { left: 70, top: 90, width: 240, height: 360, opacity: 1 };
  assert.deepEqual(posterArrivalFrame(origin, null, destination, 0, true), final);
  assert.deepEqual(posterArrivalFrame(null, null, destination, 0, false), final);
  assert.deepEqual(posterArrivalFrame(origin, { x: 10, y: 48 }, destination, 1, false), final);
  assert.deepEqual(posterArrivalFrame(origin, { x: 10, y: 48 }, destination, 2, false), final);
});

test('poster average color: decode BlurHash DC directly as a 24-bit sRGB color', () => {
  assert.equal(blurhashAverageColor('000000', fallback), '#000000');
  assert.equal(blurhashAverageColor('00TSUA', fallback), '#ffffff');
  assert.equal(blurhashAverageColor('00TI:j', fallback), '#ff0000');
  assert.equal(blurhashAverageColor('LEHV6nWB2yk8pyo0adR*.7kCMdnj', fallback), '#979695');
});

test('poster average color: absent, malformed, truncated and overflowing hashes use the fallback', () => {
  for (const invalid of [undefined, null, '', '0', '!!!!!!', '00~~~~', 'L00000', '000000x']) {
    assert.equal(blurhashAverageColor(invalid, fallback), fallback);
  }
  assert.equal(blurhashAverageColor('LEHV6nWB2yk8pyo0adR*.7kCMdn!', fallback), fallback);
});
