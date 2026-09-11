// src/components/WatchRow.tsx

import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Check, ChevronRight, Star, StarHalf, Trash2 } from 'lucide-react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { Layout } from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { posterOf } from '../data/posterMap';
import { ko } from '../i18n/ko';
import { theme } from '../theme';
import type { WatchTab } from './WatchLibrary';

const STAR_VALUES = [1, 2, 3, 4, 5] as const;
const ROW_LAYOUT = Layout.duration(theme.motion.duration.normal);
const semanticColors: typeof theme.colors & { readonly danger?: string; readonly error?: string } = theme.colors;
export const watchRemovalColor = semanticColors.danger ?? semanticColors.error ?? theme.colors.accent;

export function WatchRating({ rating }: { readonly rating: number | undefined }) {
  return (
    <View style={styles.rating} accessible accessibilityLabel={ko.profile.averageRatingLabel}
      accessibilityValue={{ min: 0, max: STAR_VALUES.length, now: rating ?? 0 }}>
      {STAR_VALUES.map(value => (
        <View key={value} style={styles.star}>
          <Star size={theme.spacing.icon.small} color={rating !== undefined && rating >= value
            ? theme.colors.accent : theme.colors.border}
            fill={rating !== undefined && rating >= value ? theme.colors.accent : theme.colors.transparent} />
          {rating !== undefined && rating > value - 1 && rating < value && (
            <StarHalf size={theme.spacing.icon.small} color={theme.colors.accent}
              fill={theme.colors.accent} style={StyleSheet.absoluteFill} />
          )}
        </View>
      ))}
      {rating !== undefined && <Text style={styles.ratingValue}>{rating.toFixed(1)}</Text>}
    </View>
  );
}

export function WatchRemoveAction({ tab, busy, onRemove }: {
  readonly tab: WatchTab;
  readonly busy: boolean;
  readonly onRemove: () => void;
}) {
  const label = tab === 'saved' ? ko.watchlist.removeSaved : ko.watchlist.removeRated;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityHint={tab === 'rated' ? ko.watchlist.removeRatingsHint : undefined}
      accessibilityState={{ disabled: busy, busy }} disabled={busy}
      onPress={onRemove} style={styles.remove}>
      {busy ? <ActivityIndicator color={theme.colors.surface} />
        : <Trash2 color={theme.colors.surface} size={theme.spacing.icon.normal} />}
      <Text style={styles.removeText}>{label}</Text>
    </Pressable>
  );
}

interface WatchRowProps {
  readonly tab: WatchTab;
  readonly movie: Movie;
  readonly rating: number | undefined;
  readonly selecting: boolean;
  readonly selected: boolean;
  readonly busy: boolean;
  readonly onSelect: (movieId: number) => void;
  readonly onLongPress: (movieId: number) => void;
  readonly onRemove: (movieId: number) => void;
  readonly onSwipeOpen: (swipeable: SwipeableMethods) => void;
}

export function WatchRow(props: WatchRowProps) {
  const swipeable = useRef<SwipeableMethods>(null);
  useEffect(() => {
    if (props.selecting) swipeable.current?.close();
  }, [props.selecting]);
  const openMovie = () => {
    if (props.selecting) props.onSelect(props.movie.id);
    else router.push({ pathname: '/movie/[id]', params: { id: props.movie.id } });
  };
  const longPress = () => {
    swipeable.current?.close();
    props.onLongPress(props.movie.id);
  };
  return (
    <Animated.View layout={ROW_LAYOUT} style={styles.row}>
      <ReanimatedSwipeable ref={swipeable} enabled={!props.selecting && !props.busy}
        overshootRight={false} overshootLeft={false} enableTrackpadTwoFingerGesture
        dragOffsetFromRightEdge={theme.spacing.md}
        rightThreshold={theme.spacing.xxxl}
        animationOptions={theme.motion.spring.cardPress}
        containerStyle={styles.swipeContainer}
        onSwipeableWillOpen={() => { if (swipeable.current) props.onSwipeOpen(swipeable.current); }}
        renderRightActions={() => <WatchRemoveAction tab={props.tab} busy={props.busy}
          onRemove={() => props.onRemove(props.movie.id)} />}>
        <WatchRowCard {...props} onCardPress={openMovie} onCardLongPress={longPress} />
      </ReanimatedSwipeable>
    </Animated.View>
  );
}

interface WatchRowCardProps extends WatchRowProps {
  readonly onCardPress: () => void;
  readonly onCardLongPress: () => void;
}

export function WatchRowCard(props: WatchRowCardProps) {
  return (
    <Pressable accessibilityRole={props.selecting ? 'checkbox' : 'button'}
      accessibilityLabel={props.movie.title}
      accessibilityState={{ checked: props.selecting ? props.selected : undefined, disabled: props.busy }}
      accessibilityActions={[{ name: 'longpress', label: props.tab === 'saved'
        ? ko.watchlist.selectSaved : ko.watchlist.selectRated }]}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'longpress') props.onCardLongPress(); }}
      disabled={props.busy} onPress={props.onCardPress} onLongPress={props.onCardLongPress}
      delayLongPress={theme.motion.duration.slow}
      style={({ pressed }) => [styles.card, (pressed || props.selected) && styles.selectedCard]}>
      <View style={styles.poster}>
        <Image source={posterOf(props.movie.id)} placeholder={{ blurhash: props.movie.blurhash }}
          recyclingKey={String(props.movie.id)} contentFit="cover" style={styles.image} />
        {props.selecting && <View style={styles.checkCircle}>
          {props.selected && <Check size={theme.spacing.icon.small} color={theme.colors.primary} />}
        </View>}
      </View>
      <View style={styles.information}>
        <Text numberOfLines={2} style={styles.title}>{props.movie.title}</Text>
        <View style={styles.metadata}>
          {props.movie.year !== null && <Text style={styles.metadataText}>{props.movie.year}</Text>}
          {props.movie.runtime !== null && <Text style={styles.metadataText}>{ko.detail.runtime(props.movie.runtime)}</Text>}
        </View>
        <View style={styles.genres}>
          {props.movie.genres.slice(0, 2).map(genre => <Text key={genre} style={styles.genre}>{genre}</Text>)}
        </View>
        <WatchRating rating={props.rating} />
      </View>
      {!props.selecting && <ChevronRight color={theme.colors.textSecondary} size={theme.spacing.icon.small} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingBottom: theme.spacing.poster.gap },
  swipeContainer: { borderRadius: theme.spacing.radius.poster },
  card: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.spacing.radius.poster,
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg,
    padding: theme.spacing.md,
    borderWidth: theme.spacing.border.divider, borderColor: theme.colors.border,
  },
  selectedCard: { borderColor: theme.colors.accent, backgroundColor: theme.colors.surface },
  poster: { ...theme.poster.card, width: theme.spacing.xxxl + theme.spacing.xxl },
  image: { ...theme.poster.image, width: '100%' },
  checkCircle: { ...theme.poster.favorite, width: theme.spacing.xxl, height: theme.spacing.xxl },
  information: { flex: theme.spacing.layout.flex, minWidth: theme.spacing.none, gap: theme.spacing.sm },
  title: { ...theme.typography.label, color: theme.colors.text },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md },
  metadataText: { ...theme.typography.caption, color: theme.colors.textSecondary },
  genres: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  genre: { ...theme.typography.caption, color: theme.colors.textSecondary },
  rating: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing.xxs },
  star: { width: theme.spacing.icon.small, height: theme.spacing.icon.small },
  ratingValue: { ...theme.typography.caption, color: theme.colors.text, marginLeft: theme.spacing.xs },
  remove: {
    width: theme.spacing.xxxl * 2,
    backgroundColor: watchRemovalColor,
    alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm,
    borderRadius: theme.spacing.radius.poster,
  },
  removeText: { ...theme.typography.label, color: theme.colors.surface },
});
