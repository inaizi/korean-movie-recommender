// src/components/SearchResults.tsx

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Heart, RefreshCw } from 'lucide-react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { posterOf } from '../data/posterMap';
import { ko } from '../i18n/ko';
import { useUserStore } from '../store/userStore';
import { theme } from '../theme';
import { StateIllustration } from './StateIllustration';

const COLUMN_COUNT = 3;
const RESULT_ENTER = FadeIn.duration(theme.motion.duration.normal);
const RESULT_EXIT = FadeOut.duration(theme.motion.duration.normal);

export function SearchPosterCard({ movie, width }: {
  readonly movie: Movie;
  readonly width: number;
}) {
  const saved = useUserStore(state => state.watchlist.has(movie.id));
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const toggleSaved = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await useUserStore.getState().toggleWatchlist(movie.id);
    } catch {
      Alert.alert(ko.common.dataError, undefined, [{ text: ko.common.confirm }]);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={[styles.card, { width }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={movie.title}
        onPress={() => router.push({ pathname: '/movie/[id]', params: { id: movie.id } })}>
        <View style={styles.poster}>
          <Image source={posterOf(movie.id)} placeholder={{ blurhash: movie.blurhash }}
            recyclingKey={String(movie.id)} contentFit="cover" style={styles.image}
            accessibilityIgnoresInvertColors />
          <Pressable accessibilityRole="button" accessibilityState={{ selected: saved, disabled: busy }}
            accessibilityLabel={saved ? ko.detail.removeFromWatchlist : ko.detail.addToWatchlist}
            disabled={busy} onPress={event => { event.stopPropagation(); void toggleSaved(); }}
            style={styles.favorite}>
            <Heart size={theme.spacing.icon.small} color={theme.colors.primary}
              fill={saved ? theme.colors.primary : theme.colors.transparent}
              strokeWidth={theme.spacing.icon.stroke} />
          </Pressable>
        </View>
        <Text numberOfLines={2} style={styles.title}>{movie.title}</Text>
        {movie.year !== null && <Text style={styles.year}>{movie.year}</Text>}
      </Pressable>
    </View>
  );
}

interface SearchResultsProps {
  readonly movies: readonly Movie[];
  readonly bottomInset: number;
}

export function SearchResults({ movies, bottomInset }: SearchResultsProps) {
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(
    Math.min(windowWidth, theme.spacing.layout.contentMaxWidth));
  const signature = movies.map(movie => movie.id).join(',');
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);
  const posterWidth = (containerWidth - theme.spacing.layout.screenHorizontal * 2
    - theme.spacing.poster.gap * (COLUMN_COUNT - 1)) / COLUMN_COUNT;

  return (
    <View style={styles.results} onLayout={event => setContainerWidth(event.nativeEvent.layout.width)}>
      <Animated.View key={signature} entering={mounted.current ? RESULT_ENTER : undefined}
        exiting={RESULT_EXIT} style={StyleSheet.absoluteFill}>
        <FlatList
          data={movies}
          keyExtractor={movie => String(movie.id)}
          renderItem={({ item }) => <SearchPosterCard movie={item} width={posterWidth} />}
          numColumns={COLUMN_COUNT}
          columnWrapperStyle={styles.columns}
          contentContainerStyle={[styles.grid, { paddingBottom: bottomInset + theme.spacing.xl }]}
          ListEmptyComponent={<SearchFeedback />}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  results: { flex: theme.spacing.layout.flex },
  grid: {
    flexGrow: theme.spacing.layout.flex,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.xl,
    gap: theme.spacing.xl,
  },
  columns: { gap: theme.spacing.poster.gap, alignItems: 'flex-start' },
  card: { gap: theme.spacing.sm },
  poster: { ...theme.poster.card },
  image: { ...theme.poster.image, width: '100%' },
  favorite: { ...theme.poster.favorite },
  title: { ...theme.typography.label, color: theme.colors.text, marginTop: theme.spacing.md },
  year: { ...theme.typography.caption, color: theme.colors.textSecondary, marginTop: theme.spacing.xxs },
});

interface SearchFeedbackProps {
  readonly error?: boolean;
  readonly loading?: boolean;
  readonly retry?: () => void;
}

export function SearchFeedback({ error, loading, retry }: SearchFeedbackProps) {
  if (loading && !error) {
    return (
      <View style={feedbackStyles.state} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.colors.primary} />
        <Text style={feedbackStyles.subtitle}>{ko.common.loading}</Text>
      </View>
    );
  }
  return (
    <View style={feedbackStyles.state} accessibilityLiveRegion="polite">
      <StateIllustration kind={error ? 'error' : 'search'} />
      <Text accessibilityRole="header" style={feedbackStyles.title}>
        {error ? ko.common.dataError : ko.search.emptyTitle}
      </Text>
      {!error && <Text style={feedbackStyles.subtitle}>{ko.search.emptySubtitle}</Text>}
      {error && retry && (
        <Pressable accessibilityRole="button" onPress={retry} style={feedbackStyles.retry}>
          <RefreshCw size={theme.spacing.icon.small} color={theme.colors.surface} />
          <Text style={feedbackStyles.retryText}>{ko.common.retry}</Text>
        </Pressable>
      )}
    </View>
  );
}

const feedbackStyles = StyleSheet.create({
  state: {
    flexGrow: theme.spacing.layout.flex,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingVertical: theme.spacing.xxxl,
    gap: theme.spacing.md,
  },
  title: { ...theme.typography.subtitle, color: theme.colors.text, textAlign: 'center' },
  subtitle: { ...theme.typography.body, color: theme.colors.textSecondary, textAlign: 'center' },
  retry: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm,
    marginTop: theme.spacing.lg, paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md, borderRadius: theme.spacing.radius.control,
    backgroundColor: theme.colors.primary,
  },
  retryText: { ...theme.typography.label, color: theme.colors.surface },
});
