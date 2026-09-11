// __tests__/homePosterNavigation.test.tsx
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useRef } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { loadCatalog } from '../src/data/catalog';
import type { MovieOpenAction } from '../src/components/posterTransition';
import { loadSubject, loadThemeFixture } from './moduleFixture';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function setup(reducedMotion = false) {
  const dependencies = {
    'react-native': {
      View: 'View', Text: 'Text', Pressable: 'Pressable', Alert: { alert: () => undefined },
      StyleSheet: { create: (styles: unknown) => styles },
    },
    'react-native-reanimated': {
      __esModule: true, default: { View: 'AnimatedView' },
      useSharedValue: (value: number) => useRef({ value }).current,
      useAnimatedStyle: (value: () => unknown) => value(),
      useReducedMotion: () => reducedMotion,
      withTiming: (value: number) => value,
      withDelay: (_delay: number, value: number) => value,
      cancelAnimation: () => undefined,
    },
    'expo-image': { Image: 'Image' },
    'lucide-react-native': { Heart: 'Heart', ArrowUpRight: 'ArrowUpRight', Star: 'Star', StarHalf: 'StarHalf' },
    '../data/posterMap': { posterOf: (id: number) => id },
    '../store/userStore': {},
    '../theme': loadThemeFixture(),
  };
  const card = loadSubject<typeof import('../src/components/HomeCard')>('src/components/HomeCard.tsx', dependencies);
  const featured = loadSubject<typeof import('../src/components/HomeFeatured')>('src/components/HomeFeatured.tsx', {
    ...dependencies, './HomeCard': card,
  });
  return { ...card, ...featured };
}

const origin = { x: 24, y: 286, width: 120, height: 180 };
const collection = { saved: new Set<number>(), pending: new Set<number>(), onToggle: () => undefined };
const measuredNode = () => ({
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) =>
    callback(origin.x, origin.y, origin.width, origin.height),
});

test('home poster card passes the measured poster bounds to detail navigation', async () => {
  const movie = (await loadCatalog()).movies[0];
  const { HomeMovieCard } = setup();
  const calls: Parameters<MovieOpenAction>[] = [];
  let rendered!: ReactTestRenderer;
  await act(async () => {
    rendered = create(<HomeMovieCard item={{ movie, reason: '' }} width={120}
      onOpen={(...args) => calls.push(args)} {...collection} />, { createNodeMock: measuredNode });
  });
  await act(async () => { rendered.root.findByProps({ accessibilityLabel: movie.title, accessibilityRole: 'button' }).props.onPress(); });
  assert.deepEqual(calls, [[movie.id, origin]]);
  await act(async () => { rendered.unmount(); });
});

test('featured poster and detail button both use poster bounds; reduced motion skips measurement', async () => {
  const movie = (await loadCatalog()).movies[0];
  for (const reducedMotion of [false, true]) {
    const { HomeFeatured } = setup(reducedMotion);
    const calls: Parameters<MovieOpenAction>[] = [];
    let rendered!: ReactTestRenderer;
    await act(async () => {
      rendered = create(<HomeFeatured item={{ movie, reason: '' }} scrollY={{ value: 0 } as never}
        onOpen={(...args) => calls.push(args)} {...collection} />, { createNodeMock: measuredNode });
    });
    const buttons = rendered.root.findAllByType('Pressable' as never)
      .filter(button => button.props.accessibilityLabel === movie.title || !button.props.accessibilityLabel);
    assert.equal(buttons.length, 2);
    for (const button of buttons) await act(async () => { button.props.onPress(); });
    assert.deepEqual(calls, [[movie.id, reducedMotion ? null : origin], [movie.id, reducedMotion ? null : origin]]);
    await act(async () => { rendered.unmount(); });
  }
});
