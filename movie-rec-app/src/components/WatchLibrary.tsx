// src/components/WatchLibrary.tsx

import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import type { Catalog, Movie } from '../data/types';
import { ko } from '../i18n/ko';
import { useUserStore, type UserStore } from '../store/userStore';

export type WatchTab = 'saved' | 'rated';
type WatchState = Pick<UserStore, 'watchlist' | 'ratings'>;
type WatchActions = WatchState & Pick<UserStore, 'toggleWatchlist' | 'unrate'>;

interface WatchNavigation {
  readonly tab: WatchTab;
  readonly animated: boolean;
}

interface WatchLibraryState {
  readonly navigation: WatchNavigation;
  readonly ratings: UserStore['ratings'];
  readonly movies: readonly Movie[];
  readonly selection: ReturnType<typeof useWatchSelection>;
  readonly removal: ReturnType<typeof useWatchRemoval>;
  readonly selectedIds: readonly number[];
  readonly onSwipeOpen: (swipeable: SwipeableMethods) => void;
  readonly closeSwipeable: () => void;
  readonly changeTab: (tab: WatchTab) => void;
  readonly removeSelected: () => Promise<void>;
}

export function getWatchMovies(
  catalog: Catalog,
  tab: WatchTab,
  state: WatchState,
): readonly Movie[] {
  const ids = tab === 'saved' ? [...state.watchlist] : [...state.ratings.keys()];
  const positions = new Map(ids.map((id, index) => [id, index]));
  return catalog.movies.filter(movie => positions.has(movie.id))
    .sort((left, right) => (positions.get(right.id) ?? 0) - (positions.get(left.id) ?? 0));
}

export async function removeWatchMovies(
  movieIds: readonly number[],
  tab: WatchTab,
  getState: () => WatchActions = useUserStore.getState,
): Promise<void> {
  for (const movieId of new Set(movieIds)) {
    const state = getState();
    if (tab === 'saved' && state.watchlist.has(movieId)) {
      await state.toggleWatchlist(movieId);
    } else if (tab === 'rated' && state.ratings.has(movieId)) {
      await state.unrate(movieId);
    }
  }
}

export function useWatchSelection() {
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<readonly number[]>([]);
  const clear = useCallback(() => {
    setSelecting(false);
    setSelectedIds([]);
  }, []);
  const begin = useCallback((movieId: number) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setSelecting(true);
    setSelectedIds(current => current.includes(movieId) ? current : [...current, movieId]);
  }, []);
  const toggle = useCallback((movieId: number) => {
    setSelectedIds(current => current.includes(movieId)
      ? current.filter(id => id !== movieId) : [...current, movieId]);
  }, []);
  return {
    selecting,
    selectedIds,
    begin,
    toggle,
    clear,
  };
}

function confirmRatingRemoval(count: number): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert(ko.watchlist.removeRatingsDialogTitle, ko.watchlist.removeRatingsDialogBody(count), [
      { text: ko.common.cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: ko.watchlist.removeRated, style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function useWatchRemoval(tab: WatchTab) {
  const [pendingIds, setPendingIds] = useState<readonly number[]>([]);
  const pending = useRef(false);
  const remove = useCallback(async (ids: readonly number[]): Promise<boolean> => {
    if (pending.current || ids.length === 0) return false;
    const movieIds = [...new Set(ids)];
    pending.current = true;
    try {
      if (tab === 'rated' && !await confirmRatingRemoval(movieIds.length)) return false;
      setPendingIds(movieIds);
      await removeWatchMovies(movieIds, tab);
      return true;
    } catch {
      Alert.alert(ko.common.dataError, undefined, [{ text: ko.common.confirm }]);
      return false;
    } finally {
      pending.current = false;
      setPendingIds([]);
    }
  }, [tab]);
  return {
    pendingIds,
    busy: pendingIds.length > 0,
    remove,
  };
}

export function useWatchLibrary(catalog: Catalog | null): WatchLibraryState {
  const [navigation, setNavigation] = useState<WatchNavigation>({
    tab: 'saved',
    animated: false,
  });
  const ratings = useUserStore(state => state.ratings);
  const watchlist = useUserStore(state => state.watchlist);
  const selection = useWatchSelection();
  const removal = useWatchRemoval(navigation.tab);
  const openSwipeable = useRef<SwipeableMethods | null>(null);
  const movies = useMemo(() => catalog
    ? getWatchMovies(catalog, navigation.tab, { ratings, watchlist }) : [],
  [catalog, navigation.tab, ratings, watchlist]);
  const selectedIds = selection.selectedIds.filter(id => movies.some(movie => movie.id === id));
  const closeSwipeable = useCallback(() => openSwipeable.current?.close(), []);
  const onSwipeOpen = useCallback((swipeable: SwipeableMethods) => {
    if (openSwipeable.current !== swipeable) openSwipeable.current?.close();
    openSwipeable.current = swipeable;
  }, []);
  const changeTab = (tab: WatchTab) => {
    if (tab === navigation.tab || removal.busy) return;
    closeSwipeable();
    selection.clear();
    setNavigation({ tab, animated: true });
  };
  const removeSelected = async () => {
    if (await removal.remove(selectedIds)) selection.clear();
  };
  return {
    navigation,
    ratings,
    movies,
    selection,
    removal,
    selectedIds,
    onSwipeOpen,
    closeSwipeable,
    changeTab,
    removeSelected,
  };
}
