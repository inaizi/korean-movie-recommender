// __tests__/watchRemoval.test.tsx
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { WatchTab } from '../src/components/WatchLibrary';
import { loadCatalog } from '../src/data/catalog';
import { loadSubject, loadThemeFixture } from './moduleFixture';
import { actionFixtures, animationFixture, iconFixture } from './userActionFixtures';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function watchFixture() {
  const fixture = actionFixtures();
  const shared = {
    'react-native': fixture.native, 'lucide-react-native': iconFixture,
    '../theme': loadThemeFixture(),
  };
  const library = loadSubject<typeof import('../src/components/WatchLibrary')>(
    'src/components/WatchLibrary.tsx', {
      ...shared,
      'expo-haptics': { impactAsync: async () => undefined, ImpactFeedbackStyle: { Medium: 'medium' } },
      '../store/userStore': { useUserStore: fixture.useUserStore },
    },
  );
  const row = loadSubject<typeof import('../src/components/WatchRow')>(
    'src/components/WatchRow.tsx', {
      ...shared, 'expo-image': { Image: 'Image' }, 'expo-router': {},
      'react-native-gesture-handler/ReanimatedSwipeable': {},
      'react-native-reanimated': animationFixture, '../data/posterMap': { posterOf: () => 1 },
    },
  );
  const controls = loadSubject<typeof import('../src/components/WatchControls')>(
    'src/components/WatchControls.tsx', {
      ...shared, 'expo-router': {}, './WatchRow': row, './StateIllustration': { StateIllustration: () => null },
    },
  );
  return { ...fixture, ...library, ...row, ...controls };
}

for (const ids of [[1], [1, 2]]) {
  test(`rated removal: ${ids.length} rating(s) wait for confirmation and cancellation preserves collections`, async () => {
    const fixture = watchFixture();
    const previous = fixture.useUserStore.getState();
    let removal!: ReturnType<typeof fixture.useWatchRemoval>;
    function Probe() { removal = fixture.useWatchRemoval('rated'); return null; }
    let rendered!: ReactTestRenderer;
    let pending!: Promise<boolean>;
    await act(async () => { rendered = create(<Probe />); });
    await act(async () => { pending = removal.remove(ids); });
    assert.deepEqual(fixture.useUserStore.getState().ratings, previous.ratings);
    assert.equal(fixture.alerts().length, 1);
    assert.ok(fixture.alerts()[0].message?.includes(String(ids.length)));
    await act(async () => {
      fixture.alerts()[0].buttons.find(button => button.style === 'cancel')?.onPress?.();
      assert.equal(await pending, false);
    });
    assert.deepEqual(fixture.useUserStore.getState(), previous);
    await act(async () => { rendered.unmount(); });
  });
}

test('rated removal: confirmed batch deletes ratings and keeps matching saved movies', async () => {
  const fixture = watchFixture();
  const previous = fixture.useUserStore.getState();
  let removal!: ReturnType<typeof fixture.useWatchRemoval>;
  function Probe() { removal = fixture.useWatchRemoval('rated'); return null; }
  let rendered!: ReactTestRenderer;
  let pending!: Promise<boolean>;
  await act(async () => { rendered = create(<Probe />); });
  await act(async () => { pending = removal.remove([1, 2]); });
  assert.equal(fixture.alerts().length, 1);
  await act(async () => {
    fixture.alerts()[0].buttons.find(button => button.style === 'destructive')?.onPress?.();
    assert.equal(await pending, true);
  });
  const current = fixture.useUserStore.getState();
  assert.equal(current.ratings.size, 0);
  assert.deepEqual(current.watchlist, previous.watchlist);
  assert.deepEqual(current.blocked, previous.blocked);
  await act(async () => { rendered.unmount(); });
});

test('rated removal: dismissing confirmation releases the pending action for another attempt', async () => {
  const fixture = watchFixture();
  let removal!: ReturnType<typeof fixture.useWatchRemoval>;
  function Probe() { removal = fixture.useWatchRemoval('rated'); return null; }
  let rendered!: ReactTestRenderer;
  let pending!: Promise<boolean>;
  await act(async () => { rendered = create(<Probe />); });
  await act(async () => { pending = removal.remove([1]); });
  assert.equal(fixture.alerts().length, 1);
  await act(async () => {
    fixture.alerts()[0].options?.onDismiss?.();
    assert.equal(await pending, false);
  });
  await act(async () => { pending = removal.remove([1]); });
  assert.equal(fixture.alerts().length, 2);
  await act(async () => {
    fixture.alerts()[1].buttons.find(button => button.style === 'cancel')?.onPress?.();
    assert.equal(await pending, false);
  });
  assert.equal(fixture.useUserStore.getState().ratings.size, 2);
  await act(async () => { rendered.unmount(); });
});

test('saved removal: removes the bookmark immediately and preserves the movie rating', async () => {
  const fixture = watchFixture();
  let removal!: ReturnType<typeof fixture.useWatchRemoval>;
  function Probe() { removal = fixture.useWatchRemoval('saved'); return null; }
  let rendered!: ReactTestRenderer;
  await act(async () => { rendered = create(<Probe />); });
  await act(async () => { assert.equal(await removal.remove([1]), true); });
  assert.equal(fixture.alerts().length, 0);
  assert.equal(fixture.useUserStore.getState().watchlist.has(1), false);
  assert.equal(fixture.useUserStore.getState().ratings.get(1), 4);
  await act(async () => { rendered.unmount(); });
});

test('rated selection: cancelling batch deletion keeps the selected rows available', async () => {
  const fixture = watchFixture();
  const catalog = await loadCatalog();
  let library!: ReturnType<typeof fixture.useWatchLibrary>;
  function Probe() { library = fixture.useWatchLibrary(catalog); return null; }
  let rendered!: ReactTestRenderer;
  let pending!: Promise<void>;
  await act(async () => { rendered = create(<Probe />); });
  await act(async () => { library.changeTab('rated'); });
  const selectedId = library.movies[0].id;
  await act(async () => { library.selection.begin(selectedId); });
  await act(async () => { pending = library.removeSelected(); });
  assert.equal(fixture.alerts().length, 1);
  await act(async () => {
    fixture.alerts()[0].buttons.find(button => button.style === 'cancel')?.onPress?.();
    await pending;
  });
  assert.equal(library.selection.selecting, true);
  assert.deepEqual(library.selectedIds, [selectedId]);
  assert.ok(library.ratings.has(selectedId));
  await act(async () => { rendered.unmount(); });
});

for (const [tab, label, selectionLabel] of [
  ['saved', '찜 취소', '찜 취소할 영화 선택'],
  ['rated', '평가 삭제', '평가를 삭제할 영화 선택'],
] as const) {
  test(`watch labels: ${tab} uses matching visible, button, and long-press accessibility text`, async () => {
    const fixture = watchFixture();
    const catalog = await loadCatalog();
    const noAction = () => undefined;
    let rendered!: ReactTestRenderer;
    await act(async () => { rendered = create(<>
      <fixture.WatchRemoveAction tab={tab} busy={false} onRemove={noAction} />
      <fixture.WatchControls tab={tab} busy={false} selecting selectedCount={1} totalCount={2}
        onTabChange={noAction} onCancel={noAction} onRemove={noAction} />
      <fixture.WatchRowCard movie={catalog.movies[0]} tab={tab as WatchTab} rating={4}
        selecting={false} selected={false} busy={false} onSelect={noAction} onLongPress={noAction}
        onRemove={noAction} onSwipeOpen={noAction} onCardPress={noAction} onCardLongPress={noAction} />
    </>); });
    assert.equal(rendered.root.findAllByProps({ accessibilityRole: 'button', accessibilityLabel: label }).length, 2);
    const card = rendered.root.findByProps({ accessibilityLabel: catalog.movies[0].title });
    assert.deepEqual(card.props.accessibilityActions, [{ name: 'longpress', label: selectionLabel }]);
    await act(async () => { rendered.unmount(); });
  });
}
