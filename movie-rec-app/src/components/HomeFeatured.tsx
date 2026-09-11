// HomeFeatured.tsx

import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowUpRight, Star, StarHalf } from 'lucide-react-native';
import Animated, {
  useAnimatedStyle, useReducedMotion, type SharedValue,
} from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import {
  HomeFavoriteButton, HomePoster, useHomePress,
  type HomeCollectionActions, type HomeMovieItem,
} from './HomeCard';
import { openMeasuredPoster, type MovieOpenAction } from './posterTransition';

const PARALLAX_RATE = 0.5;
const RATING_MAXIMUM = 5;
const RATING_PRECISION = 1;
const STAR_POSITIONS = Array.from({ length: RATING_MAXIMUM }, (_, index) => index);

interface HomeFeaturedProps extends HomeCollectionActions {
  readonly item: HomeMovieItem;
  readonly scrollY: SharedValue<number>;
  readonly onOpen: MovieOpenAction;
}

export function HomeRating({ rating }: { readonly rating: number }) {
  const value = Math.min(RATING_MAXIMUM, Math.max(0, rating));
  return (
    <View style={styles.rating}>
      <Text style={styles.ratingSource}>{ko.detail.ratingSource}</Text>
      <View style={styles.ratingLine}>
        <View style={styles.stars} accessible={false} accessibilityElementsHidden>
          {STAR_POSITIONS.map(index => {
            const filled = value >= index + 1;
            const half = !filled && value >= index + 0.5;
            return (
              <View key={index} style={styles.star}>
                <Star
                  size={theme.spacing.icon.small}
                  color={filled ? theme.colors.primary : theme.colors.border}
                  fill={filled ? theme.colors.primary : theme.colors.transparent}
                  strokeWidth={theme.spacing.icon.stroke}
                />
                {half && (
                  <StarHalf
                    size={theme.spacing.icon.small}
                    color={theme.colors.primary}
                    fill={theme.colors.primary}
                    strokeWidth={theme.spacing.icon.stroke}
                    style={StyleSheet.absoluteFill}
                  />
                )}
              </View>
            );
          })}
        </View>
        <Text style={styles.ratingValue}>{value.toFixed(RATING_PRECISION)}</Text>
      </View>
    </View>
  );
}

export function HomeFeatured({ item, scrollY, onOpen, ...collection }: HomeFeaturedProps) {
  const reducedMotion = useReducedMotion();
  const poster = useRef<View>(null);
  const openMovie = () => openMeasuredPoster(poster.current, item.movie.id, onOpen, reducedMotion);
  const { animatedStyle, onPressIn, onPressOut } = useHomePress();
  const parallaxStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: reducedMotion ? 0 : Math.max(0, scrollY.value) * PARALLAX_RATE }],
  }));
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{ko.home.featuredTitle}</Text>
      <View style={styles.surface}>
        <View style={styles.posterColumn}>
          <Animated.View style={parallaxStyle}>
            <Animated.View style={[styles.posterFrame, animatedStyle]}>
              <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.movie.title}
              accessibilityHint={ko.home.viewDetails}
              onPress={openMovie}
              onPressIn={onPressIn}
              onPressOut={onPressOut}
              >
                <View ref={poster} collapsable={false}><HomePoster movie={item.movie} /></View>
              </Pressable>
              <HomeFavoriteButton movie={item.movie} {...collection} />
            </Animated.View>
          </Animated.View>
        </View>
        <View style={styles.information}>
          <Text accessibilityRole="header" style={styles.movieTitle}>{item.movie.title}</Text>
          <View style={styles.genres}>
            {item.movie.genres.map(genre => (
              <View key={genre} style={styles.genre}>
                <Text style={styles.genreText}>{genre}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.reason}>{item.reason}</Text>
          <HomeRating rating={item.movie.rating} />
          <HomeDetailButton movieId={item.movie.id} onOpen={openMovie} />
        </View>
      </View>
    </View>
  );
}

export function HomeDetailButton({ movieId, onOpen }: {
  readonly movieId: number;
  readonly onOpen: (movieId: number) => void;
}) {
  const { animatedStyle, onPressIn, onPressOut } = useHomePress();
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        onPress={() => onOpen(movieId)}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={styles.detailButton}
      >
        <Text style={styles.detailLabel}>{ko.home.viewDetails}</Text>
        <ArrowUpRight
          color={theme.colors.primary}
          size={theme.spacing.icon.small}
          strokeWidth={theme.spacing.icon.stroke}
        />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: theme.spacing.layout.screenHorizontal, gap: theme.spacing.lg },
  sectionTitle: { ...theme.typography.subtitle, color: theme.colors.text },
  surface: {
    ...theme.surface,
    flexDirection: 'row', alignItems: 'flex-start',
    padding: theme.spacing.lg, gap: theme.spacing.lg, overflow: 'hidden',
  },
  posterColumn: { width: '42%' },
  posterFrame: { ...theme.poster.card },
  information: { flex: theme.spacing.layout.flex, minWidth: theme.spacing.none, gap: theme.spacing.md },
  movieTitle: { ...theme.typography.subtitle, color: theme.colors.text },
  genres: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  genre: {
    backgroundColor: theme.colors.background, borderRadius: theme.spacing.radius.control,
    paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.xxs,
  },
  genreText: { ...theme.typography.caption, color: theme.colors.textSecondary },
  reason: { ...theme.typography.label, color: theme.colors.textSecondary },
  rating: { gap: theme.spacing.xs },
  ratingSource: { ...theme.typography.caption, color: theme.colors.textSecondary },
  ratingLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.xs },
  stars: { flexDirection: 'row' },
  star: { width: theme.spacing.icon.small, height: theme.spacing.icon.small },
  ratingValue: { ...theme.typography.label, color: theme.colors.primary },
  detailButton: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    gap: theme.spacing.xs, minHeight: theme.spacing.poster.favoriteSize,
    paddingVertical: theme.spacing.sm, paddingHorizontal: theme.spacing.md,
    borderRadius: theme.spacing.radius.control,
    borderColor: theme.colors.border, borderWidth: theme.spacing.border.divider,
  },
  detailLabel: { ...theme.typography.label, color: theme.colors.primary },
});
