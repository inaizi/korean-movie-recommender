// src/components/DetailStory.tsx

import { useCallback, useState } from 'react';
import {
  Pressable, ScrollView, StyleSheet, Text, View,
  type NativeSyntheticEvent, type TextLayoutEventData,
} from 'react-native';
import { ChevronDown, ChevronUp, Clapperboard, UsersRound } from 'lucide-react-native';
import Animated, { FadeInDown, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { ko as messages } from '../i18n/ko';
import { theme } from '../theme';

// 现有韩语词条与详情页语义键的映射。
export const ko = {
  ...messages,
  detail: {
    ...messages.detail,
    save: messages.detail.addToWatchlist,
    unsave: messages.detail.removeFromWatchlist,
    ratedToast: messages.detail.ratingSaved,
    overviewTitle: messages.detail.synopsis,
    more: messages.detail.readMore,
    directorTitle: messages.detail.director,
    castTitle: messages.detail.cast,
    reasonTitle: messages.detail.recommendationReason,
    similarTitle: messages.detail.similarMovies,
  },
} as const;

const OVERVIEW_LINES = 3;
const informationEntrance = FadeInDown.duration(theme.motion.duration.normal)
  .delay(theme.motion.duration.slow / 4).reduceMotion(ReduceMotion.System);
const expansion = LinearTransition.duration(theme.motion.duration.normal)
  .reduceMotion(ReduceMotion.System);

export function DetailInformation({ movie }: { readonly movie: Movie }) {
  return (
    <Animated.View entering={informationEntrance} style={styles.information}>
      <Text accessibilityRole="header" style={styles.title}>{movie.title}</Text>
      {movie.originalTitle !== movie.title && (
        <Text style={styles.originalTitle}>{movie.originalTitle}</Text>
      )}
      <View style={styles.metadata}>
        {movie.year !== null && <Text style={styles.metaText}>{movie.year}</Text>}
        {movie.runtime !== null && <Text style={styles.metaText}>{ko.detail.runtime(movie.runtime)}</Text>}
      </View>
      <View style={styles.genres}>
        {movie.genres.map(genre => (
          <View key={genre} style={styles.genre}><Text style={styles.genreText}>{genre}</Text></View>
        ))}
      </View>
      <View style={styles.rating}>
        <Text style={styles.metaText}>{ko.detail.ratingSource}</Text>
        <Text style={styles.ratingValue}>{movie.rating.toFixed(1)}</Text>
      </View>
    </Animated.View>
  );
}

function DetailOverview({ overview }: { readonly overview: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const measureLines = useCallback((event: NativeSyntheticEvent<TextLayoutEventData>) => {
    setOverflows(event.nativeEvent.lines.length > OVERVIEW_LINES);
  }, []);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <Animated.View layout={expansion} style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{ko.detail.overviewTitle}</Text>
      <View>
        <Text style={[styles.overview, styles.measurement]} onTextLayout={measureLines}
          accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {overview}
        </Text>
        <Animated.View layout={expansion} style={styles.overviewClip}>
          <Text style={styles.overview} numberOfLines={expanded ? undefined : OVERVIEW_LINES}>{overview}</Text>
        </Animated.View>
      </View>
      {overflows && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
          onPress={() => setExpanded(value => !value)} style={styles.more}>
          <Text style={styles.moreText}>{expanded ? ko.detail.collapse : ko.detail.more}</Text>
          <Chevron size={theme.spacing.icon.small} color={theme.colors.primary}
            strokeWidth={theme.spacing.icon.stroke} />
        </Pressable>
      )}
    </Animated.View>
  );
}

function DetailPeople({ title, names, director = false }: {
  readonly title: string;
  readonly names: readonly string[];
  readonly director?: boolean;
}) {
  const Icon = director ? Clapperboard : UsersRound;
  if (names.length === 0) return null;
  return (
    <View style={styles.people}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, styles.peopleHeading]}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.peopleTrack}>
        {names.map((name, index) => (
          <View key={`${name}-${index}`} style={styles.person}>
            <View style={styles.personIcon}>
              <Icon size={theme.spacing.icon.normal} color={theme.colors.textSecondary}
                strokeWidth={theme.spacing.icon.stroke} />
            </View>
            <Text style={styles.personName}>{name}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function DetailStory({ movie }: { readonly movie: Movie }) {
  return (
    <View style={styles.story}>
      {movie.overview.length > 0 && <DetailOverview overview={movie.overview} />}
      <DetailPeople title={ko.detail.directorTitle} names={movie.directors} director />
      <DetailPeople title={ko.detail.castTitle} names={movie.cast} />
    </View>
  );
}

const styles = StyleSheet.create({
  information: { gap: theme.spacing.sm, alignItems: 'center' },
  title: { ...theme.typography.display, color: theme.colors.text, textAlign: 'center' },
  originalTitle: { ...theme.typography.body, color: theme.colors.textSecondary, textAlign: 'center' },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: theme.spacing.lg },
  metaText: { ...theme.typography.label, color: theme.colors.textSecondary },
  genres: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: theme.spacing.sm },
  genre: {
    borderRadius: theme.spacing.radius.control, paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs, backgroundColor: theme.colors.surface,
    borderWidth: theme.spacing.border.divider, borderColor: theme.colors.border,
  },
  genreText: { ...theme.typography.caption, color: theme.colors.textSecondary },
  rating: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginTop: theme.spacing.xs },
  ratingValue: { ...theme.typography.subtitle, color: theme.colors.primary },
  story: {
    width: '100%', maxWidth: theme.spacing.layout.contentMaxWidth, alignSelf: 'center',
    gap: theme.spacing.layout.sectionGap, marginBottom: theme.spacing.layout.sectionGap,
  },
  section: { paddingHorizontal: theme.spacing.layout.screenHorizontal, gap: theme.spacing.md },
  sectionTitle: { ...theme.typography.subtitle, color: theme.colors.text },
  overview: { ...theme.typography.body, color: theme.colors.textSecondary },
  overviewClip: { overflow: 'hidden' },
  measurement: { position: 'absolute', left: 0, right: 0, opacity: 0, pointerEvents: 'none' },
  more: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center',
    minHeight: theme.spacing.xxxl, gap: theme.spacing.xs,
  },
  moreText: { ...theme.typography.label, color: theme.colors.primary },
  people: { gap: theme.spacing.lg },
  peopleHeading: { paddingHorizontal: theme.spacing.layout.screenHorizontal },
  peopleTrack: { ...theme.poster.carousel },
  person: { width: theme.spacing.xxxl * 2, alignItems: 'center', gap: theme.spacing.sm },
  personIcon: {
    width: theme.spacing.tabBar.contentHeight, height: theme.spacing.tabBar.contentHeight,
    borderRadius: theme.spacing.radius.circle, backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border, borderWidth: theme.spacing.border.divider,
    alignItems: 'center', justifyContent: 'center',
  },
  personName: { ...theme.typography.label, color: theme.colors.text, textAlign: 'center' },
});
