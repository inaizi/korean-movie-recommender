// HomeLoading.tsx

import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue,
  withRepeat, withTiming, type SharedValue,
} from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import { useHomeCardWidth } from './HomeSection';
import { StateIllustration } from './StateIllustration';

const SKELETON_ROWS = 4;
const CARDS_PER_ROW = 3;
const SHIMMER_START = -1;
const SHIMMER_END = 1;
const REPEAT_FOREVER = -1;
const ROWS = Array.from({ length: SKELETON_ROWS }, (_, index) => index);
const COLUMNS = Array.from({ length: CARDS_PER_ROW }, (_, index) => index);

export function HomeShimmerCard({ width, progress }: {
  readonly width: number;
  readonly progress: SharedValue<number>;
}) {
  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * width }],
  }));
  return (
    <View style={[styles.card, { width }]}>
      <View style={styles.poster}>
        <Animated.View style={[styles.shimmer, shimmerStyle]}>
          <LinearGradient
            colors={[theme.colors.transparent, theme.colors.overlay.favorite, theme.colors.transparent]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>
      <View style={styles.titleLine} />
      <View style={styles.reasonLine} />
    </View>
  );
}

export function HomeLoading() {
  const width = useHomeCardWidth();
  const progress = useSharedValue(SHIMMER_START);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (!reducedMotion) {
      progress.value = withRepeat(
        withTiming(SHIMMER_END, { duration: theme.motion.duration.slow }),
        REPEAT_FOREVER,
      );
    }
    return () => cancelAnimation(progress);
  }, [progress, reducedMotion]);
  return (
    <View
      accessible
      accessibilityLabel={ko.common.loading}
      accessibilityState={{ busy: true }}
      style={styles.loading}
    >
      {ROWS.map(row => (
        <View key={row} style={styles.row}>
          <View style={styles.headingLine} />
          <View style={styles.cards}>
            {COLUMNS.map(column => <HomeShimmerCard key={column} width={width} progress={progress} />)}
          </View>
        </View>
      ))}
    </View>
  );
}

export function HomeLoadError({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <View style={styles.message}>
      <StateIllustration kind="error" />
      <Text accessibilityRole="alert" style={styles.messageText}>{ko.common.dataError}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.action}>
        <RefreshCw size={theme.spacing.icon.small} color={theme.colors.primary}
          strokeWidth={theme.spacing.icon.stroke} />
        <Text style={styles.actionText}>{ko.common.retry}</Text>
      </Pressable>
    </View>
  );
}

export function HomeEmpty({ onSearch }: { readonly onSearch: () => void }) {
  return (
    <View style={styles.message}>
      <StateIllustration kind="search" />
      <Text style={styles.messageText}>{ko.search.emptyTitle}</Text>
      <Pressable accessibilityRole="button" onPress={onSearch} style={styles.action}>
        <Text style={styles.actionText}>{ko.tabs.search}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { gap: theme.spacing.layout.sectionGap, overflow: 'hidden' },
  row: { gap: theme.spacing.lg },
  cards: {
    flexDirection: 'row', gap: theme.spacing.poster.gap,
    paddingHorizontal: theme.spacing.poster.carouselInset,
  },
  card: { gap: theme.spacing.md },
  poster: {
    ...theme.poster.image, backgroundColor: theme.colors.border,
  },
  shimmer: {
    ...StyleSheet.absoluteFill,
    width: '50%',
  },
  headingLine: {
    height: theme.typography.subtitle.lineHeight,
    width: '45%', marginHorizontal: theme.spacing.layout.screenHorizontal,
    backgroundColor: theme.colors.border, borderRadius: theme.spacing.radius.control,
  },
  titleLine: {
    height: theme.typography.label.lineHeight, width: '80%',
    backgroundColor: theme.colors.border, borderRadius: theme.spacing.radius.control,
  },
  reasonLine: {
    height: theme.typography.caption.lineHeight, width: '60%',
    backgroundColor: theme.colors.border, borderRadius: theme.spacing.radius.control,
  },
  message: {
    ...theme.surface, alignItems: 'center', padding: theme.spacing.xl,
    gap: theme.spacing.lg, marginHorizontal: theme.spacing.layout.screenHorizontal,
  },
  messageText: { ...theme.typography.body, color: theme.colors.textSecondary, textAlign: 'center' },
  action: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    minHeight: theme.spacing.poster.favoriteSize, gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.sm,
    borderColor: theme.colors.border, borderWidth: theme.spacing.border.divider,
    borderRadius: theme.spacing.radius.control,
  },
  actionText: { ...theme.typography.label, color: theme.colors.primary },
});
