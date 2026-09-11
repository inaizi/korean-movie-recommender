// src/components/ProfileVisualizations.tsx

import { useEffect } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Star } from 'lucide-react-native';

import { ko } from '../i18n/ko';
import { theme } from '../theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedInput = Animated.createAnimatedComponent(TextInput);
const PERCENT_SCALE = 100;
const TOP_GENRES = 8;
const RING_SIZE = theme.spacing.xxxl * 2 + theme.spacing.lg;
const RING_STROKE = theme.spacing.sm;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = Math.PI * 2 * RING_RADIUS;
const SPRING = {
  ...theme.motion.spring.cardPress,
  overshootClamping: true,
  reduceMotion: ReduceMotion.System,
};
const percentFormat = new Intl.NumberFormat(undefined, {
  style: 'percent', maximumFractionDigits: 0,
});

export interface ProfileGenreValue {
  readonly genre: string;
  readonly value: number;
}

interface AnimatedValueProps {
  readonly value: number;
  readonly decimals?: number;
  readonly percentage?: boolean;
}

export function ProfileAnimatedValue({
  value, decimals = 2, percentage = false,
}: AnimatedValueProps) {
  const current = useSharedValue(value);
  const formatted = percentage ? percentFormat.format(value) : value.toFixed(decimals);
  const suffix = percentage ? percentFormat.formatToParts(1)
    .filter(part => part.type === 'percentSign').map(part => part.value).join('') : '';

  useEffect(() => {
    current.value = withSpring(value, SPRING);
  }, [current, value]);

  const animatedProps = useAnimatedProps<TextInputProps & { text: string }>(() => ({
    text: `${(current.value * (percentage ? PERCENT_SCALE : 1)).toFixed(decimals)}${suffix}`,
  }));

  return (
    <AnimatedInput
      accessible={false}
      importantForAccessibility="no"
      editable={false}
      caretHidden
      pointerEvents="none"
      underlineColorAndroid={theme.colors.transparent}
      defaultValue={formatted}
      animatedProps={animatedProps}
      style={styles.numeric}
    />
  );
}

export function ProfileBar({ value, muted = false }: {
  readonly value: number;
  readonly muted?: boolean;
}) {
  const progress = useSharedValue(value);
  useEffect(() => {
    progress.value = withSpring(value, SPRING);
  }, [progress, value]);
  const animatedStyle = useAnimatedStyle(() => ({
    width: `${Math.min(1, Math.max(0, progress.value)) * PERCENT_SCALE}%`,
  }));

  return (
    <View style={styles.track}>
      <Animated.View style={[styles.fill, muted && styles.mutedFill, animatedStyle]} />
    </View>
  );
}

function ProfileProgressRing({ count, target }: {
  readonly count: number;
  readonly target: number;
}) {
  const fraction = Math.min(count / target, 1);
  const progress = useSharedValue(fraction);
  useEffect(() => {
    progress.value = withSpring(fraction, SPRING);
  }, [fraction, progress]);
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_CIRCUMFERENCE * (1 - progress.value),
    strokeOpacity: progress.value > 0 ? 1 : 0,
  }));

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={ko.profile.onboardingProgressLabel}
      accessibilityValue={{ min: 0, max: target, now: Math.min(count, target),
        text: ko.onboarding.progress(count, target) }}
      style={styles.ring}
    >
      <Svg width={RING_SIZE} height={RING_SIZE} accessible={false}>
        <Circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS}
          stroke={theme.colors.border} strokeWidth={RING_STROKE} fill={theme.colors.transparent} />
        <AnimatedCircle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS}
          stroke={theme.colors.primary} strokeWidth={RING_STROKE} fill={theme.colors.transparent}
          strokeLinecap="round" strokeDasharray={[RING_CIRCUMFERENCE, RING_CIRCUMFERENCE]}
          rotation={-90} originX={RING_SIZE / 2} originY={RING_SIZE / 2}
          animatedProps={animatedProps} />
      </Svg>
      <View pointerEvents="none" style={styles.ringCenter}>
        <Text style={styles.ringValue}>{percentFormat.format(fraction)}</Text>
      </View>
    </View>
  );
}

export function ProfileSummaryCard({ ratings, transitionCount }: {
  readonly ratings: ReadonlyMap<number, number>;
  readonly transitionCount: number;
}) {
  const count = ratings.size;
  const average = count === 0 ? 0
    : [...ratings.values()].reduce((total, rating) => total + rating, 0) / count;

  return (
    <View style={styles.summary}>
      <View style={styles.metrics}>
        <View style={styles.metric}>
          <Text style={styles.caption}>{ko.profile.ratedCountLabel}</Text>
          <Text style={styles.metricValue}>{count}</Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.caption}>{ko.profile.averageRatingLabel}</Text>
          <View style={styles.ratingValue}>
            <Star size={theme.spacing.icon.small} color={theme.colors.primary}
              strokeWidth={theme.spacing.icon.stroke} />
            <Text style={styles.average}>{average.toFixed(1)}</Text>
          </View>
        </View>
      </View>
      <View style={styles.progressSummary}>
        <ProfileProgressRing count={count} target={transitionCount} />
        <Text style={styles.progressLabel}>{ko.profile.onboardingProgressLabel}</Text>
        <Text style={styles.caption}>{ko.onboarding.progress(count, transitionCount)}</Text>
      </View>
    </View>
  );
}

export function ProfileGenreChart({ affinities, hasRatings }: {
  readonly affinities: readonly ProfileGenreValue[];
  readonly hasRatings: boolean;
}) {
  const topGenres = [...affinities].sort((left, right) => right.value - left.value)
    .slice(0, TOP_GENRES);

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {ko.profile.genrePreferencesTitle}
      </Text>
      {hasRatings && topGenres.length > 0 ? (
        <View style={styles.chart}>
          {topGenres.map(({ genre, value }) => (
            <View key={genre} accessible accessibilityLabel={genre}
              accessibilityValue={{ text: value.toFixed(2) }} style={styles.genreRow}>
              <Text numberOfLines={1} style={styles.genreLabel}>{genre}</Text>
              <View style={styles.barColumn}><ProfileBar value={value} /></View>
              <ProfileAnimatedValue value={value} />
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{ko.watchlist.ratedEmptyTitle}</Text>
          <Text style={styles.description}>{ko.watchlist.ratedEmptySubtitle}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    ...theme.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: theme.spacing.xl,
    gap: theme.spacing.lg,
  },
  metrics: { flex: 1, gap: theme.spacing.lg },
  metric: { gap: theme.spacing.xs },
  metricValue: { ...theme.typography.display, color: theme.colors.text, fontVariant: ['tabular-nums'] },
  average: { ...theme.typography.title, color: theme.colors.text, fontVariant: ['tabular-nums'] },
  ratingValue: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  caption: { ...theme.typography.caption, color: theme.colors.textSecondary },
  progressSummary: { alignItems: 'center', gap: theme.spacing.xs, flexShrink: 1 },
  progressLabel: { ...theme.typography.label, color: theme.colors.primary, textAlign: 'center' },
  ring: { width: RING_SIZE, height: RING_SIZE, marginBottom: theme.spacing.sm },
  ringCenter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  ringValue: { ...theme.typography.title, color: theme.colors.primary, fontVariant: ['tabular-nums'] },
  section: { gap: theme.spacing.xl },
  sectionTitle: { ...theme.typography.subtitle, color: theme.colors.text },
  chart: { gap: theme.spacing.lg },
  genreRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  genreLabel: { ...theme.typography.label, color: theme.colors.text, width: theme.spacing.xxxl + theme.spacing.xl },
  barColumn: { flex: 1 },
  track: { height: theme.spacing.sm, backgroundColor: theme.colors.border,
    borderRadius: theme.spacing.radius.circle, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: theme.spacing.radius.circle, backgroundColor: theme.colors.primary },
  mutedFill: { backgroundColor: theme.colors.textSecondary },
  numeric: { ...theme.typography.label, color: theme.colors.primary,
    padding: theme.spacing.none, width: theme.spacing.xxxl, textAlign: 'right', fontVariant: ['tabular-nums'] },
  empty: { borderLeftWidth: theme.spacing.border.divider, borderLeftColor: theme.colors.border,
    paddingLeft: theme.spacing.lg, gap: theme.spacing.sm },
  emptyTitle: { ...theme.typography.label, color: theme.colors.text },
  description: { ...theme.typography.body, color: theme.colors.textSecondary },
});
