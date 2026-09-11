// src/components/ProfileWeightsPanel.tsx

import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SlidersHorizontal } from 'lucide-react-native';
import Animated, {
  cancelAnimation, interpolate, ReduceMotion, useAnimatedStyle,
  useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import { ProfileBar } from './ProfileVisualizations';

export interface ProfileAlgorithmWeights {
  readonly cf: number;
  readonly svd: number;
  readonly content: number;
  readonly popularity: number;
}

const WEIGHT_ROWS = [
  { key: 'cf', label: ko.profile.collaborativeFiltering },
  { key: 'svd', label: ko.profile.latentFactors },
  { key: 'content', label: ko.profile.content },
  { key: 'popularity', label: ko.profile.popularity },
] as const;
const PERCENT_TOTAL = 100;
const SWEEP_WIDTH = theme.spacing.xxxl * 2;
const percentFormat = new Intl.NumberFormat(undefined, {
  style: 'percent', maximumFractionDigits: 0,
});

export function profileWeightPercentages(weights: ProfileAlgorithmWeights): readonly number[] {
  const values = WEIGHT_ROWS.map(({ key }) => weights[key]);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0 || values.some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error(ko.common.dataError);
  }
  const exact = values.map(value => value / total * PERCENT_TOTAL);
  const whole = exact.map(Math.floor);
  const remaining = PERCENT_TOTAL - whole.reduce((sum, value) => sum + value, 0);
  const ranked = exact.map((value, index) => ({ index, fraction: value - whole[index] }))
    .sort((left, right) => right.fraction - left.fraction);
  const roundedUp = new Set(ranked.slice(0, remaining).map(({ index }) => index));
  return whole.map((value, index) => value + (roundedUp.has(index) ? 1 : 0));
}

function useRatingSweep(ratings: ReadonlyMap<number, number>, width: number) {
  const previousRatings = useRef(ratings);
  const phase = useSharedValue(1);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const changed = previousRatings.current !== ratings;
    previousRatings.current = ratings;
    if (!changed || reducedMotion) return;
    cancelAnimation(phase);
    phase.value = 0;
    phase.value = withTiming(1, {
      duration: theme.motion.duration.slow,
      reduceMotion: ReduceMotion.System,
    });
  }, [phase, ratings, reducedMotion]);

  useEffect(() => () => cancelAnimation(phase), [phase]);

  return useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 0.5, 1], [0, 1, 0]),
    transform: [{ translateX: -SWEEP_WIDTH + phase.value * (width + SWEEP_WIDTH) }],
  }));
}

export function ProfileWeightsPanel({ weights, ratings }: {
  readonly weights: ProfileAlgorithmWeights;
  readonly ratings: ReadonlyMap<number, number>;
}) {
  const [width, setWidth] = useState(0);
  const sweepStyle = useRatingSweep(ratings, width);
  const percentages = profileWeightPercentages(weights);

  return (
    <View style={styles.panel} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <View style={styles.heading}>
        <SlidersHorizontal color={theme.colors.primary} size={theme.spacing.icon.small}
          strokeWidth={theme.spacing.icon.stroke} />
        <Text accessibilityRole="header" style={styles.title}>{ko.profile.weightsTitle}</Text>
      </View>
      <View style={styles.rows}>
        {WEIGHT_ROWS.map(({ key, label }, index) => (
          <View key={key} style={styles.row} accessible accessibilityLabel={label}
            accessibilityValue={{ text: percentFormat.format(percentages[index] / PERCENT_TOTAL) }}>
            <View style={styles.rowHeading}>
              <Text style={styles.label}>{label}</Text>
              <Text style={styles.percentage}>
                {percentFormat.format(percentages[index] / PERCENT_TOTAL)}
              </Text>
            </View>
            <ProfileBar value={weights[key]} muted={key === 'popularity'} />
          </View>
        ))}
      </View>
      <Animated.View pointerEvents="none" accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants" style={[styles.sweep, sweepStyle]}>
        <LinearGradient
          colors={[theme.colors.transparent, theme.colors.overlay.favorite, theme.colors.transparent]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderWidth: theme.spacing.border.divider,
    borderRadius: theme.spacing.radius.surface,
    padding: theme.spacing.xl,
    gap: theme.spacing.xl,
    overflow: 'hidden',
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  title: {
    ...theme.typography.subtitle,
    flexShrink: 1,
    color: theme.colors.text,
  },
  rows: { gap: theme.spacing.lg },
  row: { gap: theme.spacing.sm },
  rowHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  label: { ...theme.typography.label, color: theme.colors.textSecondary, flexShrink: 1 },
  percentage: { ...theme.typography.label, color: theme.colors.primary, fontVariant: ['tabular-nums'] },
  sweep: {
    position: 'absolute',
    top: theme.spacing.none,
    bottom: theme.spacing.none,
    left: theme.spacing.none,
    width: SWEEP_WIDTH,
  },
});
