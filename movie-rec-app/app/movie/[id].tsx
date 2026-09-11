// app/movie/[id].tsx

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { z } from 'zod';

import { getCatalog, loadCatalog } from '../../src/data/catalog';
import type { Catalog, Movie } from '../../src/data/types';
import { useUserStore } from '../../src/store/userStore';
import { theme } from '../../src/theme';
import { DetailFrame, DetailNavigation, parseDetailOrigin } from '../../src/components/DetailFrame';
import { DetailActions, DetailRating, DetailToast } from '../../src/components/DetailControls';
import { DetailInformation, DetailStory, ko } from '../../src/components/DetailStory';
import { DetailRecommendations } from '../../src/components/DetailRecommendations';

const movieIdSchema = z.coerce.number().int().positive().safe();
type DetailParams = Record<string, string | string[] | undefined>;
type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly catalog: Catalog };
type Notice = { readonly text: string; readonly revision: number };

function useDetailCatalog() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    void Promise.all([loadCatalog(), useUserStore.getState().hydrate()])
      .then(() => { if (active) setState({ status: 'ready', catalog: getCatalog() }); })
      .catch(() => { if (active) setState({ status: 'error' }); });
    return () => { active = false; };
  }, [attempt]);
  return { state, retry };
}

function DetailStatus({ loading, onRetry, onClose }: {
  readonly loading: boolean;
  readonly onRetry?: () => void;
  readonly onClose: () => void;
}) {
  return (
    <SafeAreaView style={styles.status}>
      {loading && <ActivityIndicator color={theme.colors.primary} />}
      <Text accessibilityLiveRegion="polite" style={styles.statusText}>
        {loading ? ko.common.loading : ko.common.dataError}
      </Text>
      {!loading && onRetry && (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.statusButton}>
          <Text style={styles.buttonText}>{ko.common.retry}</Text>
        </Pressable>
      )}
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.statusButton}>
        <Text style={styles.buttonText}>{ko.common.close}</Text>
      </Pressable>
    </SafeAreaView>
  );
}

function useDetailActions(movieId: number) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback((text: string) => {
    setNotice(previous => ({ text, revision: (previous?.revision ?? 0) + 1 }));
  }, []);
  const run = useCallback(async (action: () => Promise<void>, message: string) => {
    try {
      await action();
      notify(message);
      return true;
    } catch {
      notify(ko.common.dataError);
      return false;
    }
  }, [notify]);
  const rate = useCallback((value: number) => run(
    () => useUserStore.getState().rate(movieId, value), ko.detail.ratedToast,
  ), [movieId, run]);
  const save = useCallback(() => {
    const saved = useUserStore.getState().watchlist.has(movieId);
    return run(() => useUserStore.getState().toggleWatchlist(movieId),
      saved ? ko.detail.watchlistRemoved : ko.detail.watchlistAdded);
  }, [movieId, run]);
  const block = useCallback(() => run(
    () => useUserStore.getState().block(movieId), ko.detail.notInterestedSaved,
  ), [movieId, run]);
  return { notice, rate, save, block };
}

function DetailContent({ catalog, movie, params, onClose }: {
  readonly catalog: Catalog;
  readonly movie: Movie;
  readonly params: DetailParams;
  readonly onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const scrollY = useSharedValue(0);
  const frameHeight = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler(event => { scrollY.value = event.contentOffset.y; });
  const rating = useUserStore(state => state.ratings.get(movie.id) ?? 0);
  const saved = useUserStore(state => state.watchlist.has(movie.id));
  const blocked = useUserStore(state => state.blocked.has(movie.id));
  const actions = useDetailActions(movie.id);
  const origin = useMemo(() => parseDetailOrigin(params), [params]);
  return (
    <View style={styles.screen}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={theme.spacing.lg}
        contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false}
        showsVerticalScrollIndicator={false} bounces overScrollMode="always"
        removeClippedSubviews={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + theme.spacing.xxxl }}>
        <DetailFrame movie={movie} origin={origin} scrollY={scrollY} frameHeight={frameHeight} />
        <View style={styles.body}>
          <DetailInformation movie={movie} />
          <DetailRating rating={rating} onRate={actions.rate} />
          <DetailActions saved={saved} blocked={blocked} onSave={actions.save} onBlock={actions.block} />
        </View>
        <DetailStory movie={movie} />
        <DetailRecommendations catalog={catalog} movie={movie} />
      </Animated.ScrollView>
      <DetailNavigation title={movie.title} scrollY={scrollY} frameHeight={frameHeight} onClose={onClose} />
      {actions.notice && <DetailToast key={actions.notice.revision} text={actions.notice.text} />}
    </View>
  );
}

export function MovieScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const { state, retry } = useDetailCatalog();
  const parsedId = movieIdSchema.safeParse(typeof params.id === 'string' ? params.id : undefined);
  const onClose = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [router]);
  const movie = state.status === 'ready' && parsedId.success
    ? state.catalog.movies[state.catalog.indexOf(parsedId.data)] : undefined;
  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      <Stack.Screen options={{ headerShown: false, animation: 'none' }} />
      {state.status === 'ready' && movie ? (
        <DetailContent key={movie.id} catalog={state.catalog} movie={movie} params={params} onClose={onClose} />
      ) : (
        <DetailStatus loading={state.status === 'loading' && parsedId.success}
          onRetry={state.status === 'error' ? retry : undefined} onClose={onClose} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: theme.spacing.layout.flex, backgroundColor: theme.colors.background },
  body: {
    width: '100%', maxWidth: theme.spacing.layout.contentMaxWidth, alignSelf: 'center',
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    gap: theme.spacing.xl, marginBottom: theme.spacing.layout.sectionGap,
  },
  status: {
    flex: theme.spacing.layout.flex, alignItems: 'center', justifyContent: 'center',
    padding: theme.spacing.xl, gap: theme.spacing.lg,
  },
  statusText: { ...theme.typography.body, color: theme.colors.textSecondary, textAlign: 'center' },
  statusButton: {
    minHeight: theme.spacing.xxxl, paddingHorizontal: theme.spacing.xl,
    alignItems: 'center', justifyContent: 'center',
    borderRadius: theme.spacing.radius.control, backgroundColor: theme.colors.surface,
  },
  buttonText: { ...theme.typography.label, color: theme.colors.primary },
});

export default MovieScreen;
