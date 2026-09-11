// src/components/OnboardingCard.tsx

import {
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { posterOf } from '../data/posterMap';
import { ko } from '../i18n/ko';
import { theme } from '../theme';

interface OnboardingCardProps {
  readonly movie: Movie;
  readonly likeStyle?: AnimatedStyle<ViewStyle>;
  readonly dislikeStyle?: AnimatedStyle<ViewStyle>;
}

function OnboardingWatermarks({ likeStyle, dislikeStyle }: Pick<OnboardingCardProps, 'likeStyle' | 'dislikeStyle'>) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {likeStyle && <Animated.View style={[styles.watermark, styles.like, likeStyle]}>
        <Text style={styles.watermarkText}>{ko.onboarding.likeWatermark}</Text>
      </Animated.View>}
      {dislikeStyle && <Animated.View style={[styles.watermark, styles.dislike, dislikeStyle]}>
        <Text style={styles.watermarkText}>{ko.onboarding.dislikeWatermark}</Text>
      </Animated.View>}
    </View>
  );
}

function OnboardingMovieInfo({ movie }: { readonly movie: Movie }) {
  return (
    <View style={styles.info}>
      <Text accessibilityRole="header" style={styles.title}>{movie.title}</Text>
      <View style={styles.metadata}>
        {movie.year !== null && <Text style={styles.year}>{movie.year}</Text>}
        <View style={styles.genres}>
          {movie.genres.map(genre => <View key={genre} style={styles.genre}>
            <Text style={styles.genreLabel}>{genre}</Text>
          </View>)}
        </View>
      </View>
    </View>
  );
}

export function OnboardingCard({ movie, likeStyle, dislikeStyle }: OnboardingCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.poster}>
        <Image
          source={posterOf(movie.id)}
          placeholder={{ blurhash: movie.blurhash }}
          contentFit="cover"
          placeholderContentFit="cover"
          recyclingKey={String(movie.id)}
          style={styles.image}
          accessible={false}
        />
        <OnboardingWatermarks likeStyle={likeStyle} dislikeStyle={dislikeStyle} />
      </View>
      <OnboardingMovieInfo movie={movie} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    ...theme.poster.card,
    width: '100%',
  },
  poster: {
    aspectRatio: theme.spacing.poster.aspectRatio,
    width: '100%',
    borderTopLeftRadius: theme.spacing.radius.poster,
    borderTopRightRadius: theme.spacing.radius.poster,
    overflow: 'hidden',
    backgroundColor: theme.colors.border,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  info: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  title: {
    ...theme.typography.subtitle,
    color: theme.colors.text,
  },
  metadata: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  year: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
  },
  genres: {
    flex: theme.spacing.layout.flex,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: theme.spacing.sm,
    rowGap: theme.spacing.xs,
  },
  genre: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.spacing.radius.control,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xxs,
  },
  genreLabel: {
    ...theme.typography.caption,
    color: theme.colors.primary,
  },
  watermark: {
    position: 'absolute',
    top: theme.spacing.lg,
    width: theme.spacing.xxxl + theme.spacing.xxl,
    height: theme.spacing.xxxl + theme.spacing.xxl,
    borderRadius: theme.spacing.radius.circle,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.overlay.favorite,
    boxShadow: theme.poster.favorite.boxShadow,
    borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.border,
  },
  like: {
    left: theme.spacing.lg,
  },
  dislike: {
    right: theme.spacing.lg,
  },
  watermarkText: {
    ...theme.typography.subtitle,
    color: theme.colors.primary,
  },
});
