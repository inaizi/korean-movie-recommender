// HomeCard.tsx

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Heart } from 'lucide-react-native';
import Animated, {
  cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withTiming,
} from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { posterOf } from '../data/posterMap';
import { ko } from '../i18n/ko';
import { useUserStore } from '../store/userStore';
import { theme } from '../theme';
import { openMeasuredPoster, type MovieOpenAction } from './posterTransition';

const PRESSED_SCALE = 0.96;
const RESTING_SCALE = 1;
const HIDDEN_OPACITY = 0;
const VISIBLE_OPACITY = 1;

export interface HomeMovieItem {
  readonly movie: Movie;
  readonly reason: string;
}

export interface HomeCollectionActions {
  readonly saved: ReadonlySet<number>;
  readonly pending: ReadonlySet<number>;
  readonly onToggle: (movieId: number) => void;
}

export function useHomeWatchlist(): HomeCollectionActions {
  const watchlist = useUserStore(state => state.watchlist);
  const toggleWatchlist = useUserStore(state => state.toggleWatchlist);
  const pendingRef = useRef<ReadonlySet<number>>(new Set());
  const [overrides, setOverrides] = useState<ReadonlyMap<number, boolean>>(new Map());
  const onToggle = useCallback((movieId: number) => {
    if (pendingRef.current.has(movieId)) return;
    pendingRef.current = new Set([...pendingRef.current, movieId]);
    const selected = !useUserStore.getState().watchlist.has(movieId);
    setOverrides(current => new Map([...current, [movieId, selected]]));
    void toggleWatchlist(movieId).catch(() => {
      Alert.alert(ko.common.dataError, undefined, [{ text: ko.common.confirm }]);
    }).finally(() => {
      pendingRef.current = new Set([...pendingRef.current].filter(id => id !== movieId));
      setOverrides(current => new Map([...current].filter(([id]) => id !== movieId)));
    });
  }, [toggleWatchlist]);
  const saved = new Set([
    ...[...watchlist].filter(id => overrides.get(id) !== false),
    ...[...overrides].filter(([, selected]) => selected).map(([id]) => id),
  ]);
  return { saved, pending: new Set(overrides.keys()), onToggle };
}

export function useHomePress() {
  const scale = useSharedValue(RESTING_SCALE);
  const reducedMotion = useReducedMotion();
  const duration = reducedMotion ? theme.motion.duration.instant : theme.motion.duration.fast;
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const onPressIn = () => { scale.value = withTiming(PRESSED_SCALE, { duration }); };
  const onPressOut = () => { scale.value = withTiming(RESTING_SCALE, { duration }); };
  return { animatedStyle, onPressIn, onPressOut };
}

export function HomePoster({ movie }: { readonly movie: Movie }) {
  return (
    <Image
      source={posterOf(movie.id)}
      placeholder={{ blurhash: movie.blurhash }}
      contentFit="cover"
      cachePolicy="memory-disk"
      accessibilityLabel={movie.title}
      style={styles.poster}
    />
  );
}

export function HomeFavoriteButton({ movie, saved, pending, onToggle }: {
  readonly movie: Movie;
} & HomeCollectionActions) {
  const selected = saved.has(movie.id);
  const busy = pending.has(movie.id);
  const { animatedStyle, onPressIn, onPressOut } = useHomePress();
  return (
    <Animated.View style={[styles.favorite, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={selected ? ko.detail.removeFromWatchlist : ko.detail.addToWatchlist}
        accessibilityState={{ selected, disabled: busy, busy }}
        disabled={busy}
        onPress={() => onToggle(movie.id)}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={styles.favoriteTarget}
      >
        <Heart
          color={theme.colors.primary}
          fill={selected ? theme.colors.primary : theme.colors.transparent}
          size={theme.spacing.icon.small}
          strokeWidth={theme.spacing.icon.stroke}
        />
      </Pressable>
    </Animated.View>
  );
}

interface HomeMovieCardProps extends HomeCollectionActions {
  readonly item: HomeMovieItem;
  readonly width: number;
  readonly onOpen: MovieOpenAction;
  readonly animate?: boolean;
  readonly index?: number;
}

export function HomeMovieCard({
  item, width, onOpen, animate = false, index = 0, ...collection
}: HomeMovieCardProps) {
  const [entrance] = useState(() => ({ animate, index }));
  const poster = useRef<View>(null);
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(entrance.animate && !reducedMotion ? HIDDEN_OPACITY : VISIBLE_OPACITY);
  const { animatedStyle, onPressIn, onPressOut } = useHomePress();
  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    if (entrance.animate && !reducedMotion) {
      opacity.value = withDelay(
        entrance.index * theme.motion.duration.fast,
        withTiming(VISIBLE_OPACITY, { duration: theme.motion.duration.normal }),
      );
    }
    return () => cancelAnimation(opacity);
  }, [entrance, opacity, reducedMotion]);
  return (
    <Animated.View style={[styles.card, { width }, fadeStyle, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.movie.title}
        accessibilityHint={ko.home.viewDetails}
        onPress={() => openMeasuredPoster(poster.current, item.movie.id, onOpen, reducedMotion)}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={styles.cardContent}
      >
        <View ref={poster} collapsable={false} style={styles.posterShadow}><HomePoster movie={item.movie} /></View>
        <View style={styles.description}>
          <Text numberOfLines={1} style={styles.title}>{item.movie.title}</Text>
          <Text numberOfLines={1} style={styles.reason}>{item.reason}</Text>
        </View>
      </Pressable>
      <HomeFavoriteButton movie={item.movie} {...collection} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flexShrink: theme.spacing.none },
  cardContent: { gap: theme.spacing.md },
  posterShadow: { ...theme.poster.card },
  poster: { ...theme.poster.image, width: '100%' },
  favorite: { ...theme.poster.favorite },
  favoriteTarget: {
    width: '100%', height: '100%', borderRadius: theme.spacing.radius.circle,
    alignItems: 'center', justifyContent: 'center',
  },
  description: { gap: theme.spacing.xs },
  title: { ...theme.typography.label, color: theme.colors.text },
  reason: { ...theme.typography.caption, color: theme.colors.textSecondary },
});
