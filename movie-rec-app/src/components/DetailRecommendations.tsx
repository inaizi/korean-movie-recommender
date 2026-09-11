// src/components/DetailRecommendations.tsx

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ChartNoAxesColumnIncreasing } from 'lucide-react-native';
import { z } from 'zod';

import type { Catalog, Movie } from '../data/types';
import { createEngine, type Weights } from '../recommender';
import { contributionShares } from '../recommender/contributions';
import { useUserStore } from '../store/userStore';
import { theme } from '../theme';
import { DetailPosterLink } from './DetailFrame';
import { ko } from './DetailStory';

const SIMILAR_COUNT = 10;
const componentKeys = ['cf', 'svd', 'content', 'popularity'] as const;
const componentLabels = {
  cf: ko.profile.collaborativeFiltering,
  svd: ko.profile.latentFactors,
  content: ko.profile.content,
  popularity: ko.profile.popularity,
} as const;
const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 0 });
const similarIdSchema = z.union([
  z.number().int().nonnegative(),
  z.object({ movieId: z.number().int().nonnegative() }).transform(value => value.movieId),
]);
type DetailEngine = ReturnType<typeof createEngine>;
type DetailRecommendation = ReturnType<DetailEngine['recommend']>[number];
type RecommendationState = {
  readonly recommendation: DetailRecommendation | null;
  readonly weights: Weights | null;
  readonly similar: readonly Movie[];
  readonly loading: boolean;
  readonly failed: boolean;
};

function resolveSimilar(candidates: readonly unknown[], catalog: Catalog, movieId: number,
  blocked: ReadonlySet<number>): readonly Movie[] {
  const ids = candidates.flatMap(candidate => {
    const parsed = similarIdSchema.safeParse(candidate);
    return parsed.success ? [parsed.data] : [];
  });
  return [...new Set(ids)].flatMap(id => {
    const movie: Movie | undefined = catalog.movies[catalog.indexOf(id)];
    return movie && id !== movieId && !blocked.has(id) ? [movie] : [];
  }).slice(0, SIMILAR_COUNT);
}

function useDetailRecommendations(catalog: Catalog, movieId: number) {
  const profileVersion = useUserStore(state => state.profileVersion);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<RecommendationState>({
    recommendation: null, weights: null, similar: [], loading: true, failed: false,
  });
  const engine = useMemo(() => {
    try { return createEngine(catalog); } catch { return null; }
  }, [catalog, attempt]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    let active = true;
    setState(previous => ({ ...previous, loading: true, failed: false }));
    const frame = requestAnimationFrame(() => {
      if (!active) return;
      try {
        if (!engine) throw new Error(ko.common.dataError);
        const snapshot = useUserStore.getState();
        // 当前影片作为候选，归因由其余评分决定；用户 store 保持只读。
        const profile = {
          ratings: new Map([...snapshot.ratings].filter(([id]) => id !== movieId)),
          blocked: new Set([...snapshot.blocked].filter(id => id !== movieId)),
        };
        const excludeIds = new Set(Array.from(catalog.itemIds).filter(id => id !== movieId));
        const candidates: readonly DetailRecommendation[] = engine.recommend(profile, { limit: 1, excludeIds });
        const recommendation = candidates.find(candidate => candidate.movieId === movieId) ?? null;
        if (!recommendation) throw new Error(ko.common.dataError);
        const similar = resolveSimilar(engine.similarTo(movieId, SIMILAR_COUNT), catalog, movieId, snapshot.blocked);
        if (active) setState({ recommendation, weights: engine.weightsFor(profile.ratings.size), similar, loading: false, failed: false });
      } catch {
        if (active) setState(previous => ({ ...previous, loading: false, failed: true }));
      }
    });
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [catalog, engine, movieId, profileVersion, attempt]);
  return { ...state, retry };
}

function DetailReason({ recommendation, weights }: {
  readonly recommendation: DetailRecommendation; readonly weights: Weights;
}) {
  const shares = contributionShares(recommendation.components, weights);
  const values = componentKeys.map(key => shares[key]);
  return (
    <View style={styles.reasonCard}>
      <View style={styles.reasonHeading}>
        <ChartNoAxesColumnIncreasing size={theme.spacing.icon.small} color={theme.colors.primary}
          strokeWidth={theme.spacing.icon.stroke} />
        <Text accessibilityRole="header" style={styles.sectionTitle}>{ko.detail.reasonTitle}</Text>
      </View>
      <Text style={styles.reasonText}>{recommendation.reason}</Text>
      <View style={styles.contributions}>
        {componentKeys.map((key, index) => (
          <View key={key} style={styles.contribution} accessible
            accessibilityLabel={`${componentLabels[key]} ${percent.format(values[index])}`}>
            <View style={styles.contributionHeading}>
              <Text style={styles.componentLabel}>{componentLabels[key]}</Text>
              <Text style={styles.componentValue}>{percent.format(values[index])}</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.bar, { width: `${values[index] * 100}%` }]} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export function DetailRecommendations({ catalog, movie }: { readonly catalog: Catalog; readonly movie: Movie }) {
  const { recommendation, weights, similar, loading, failed, retry } = useDetailRecommendations(catalog, movie.id);
  const window = useWindowDimensions();
  const cardWidth = Math.min(window.width, theme.spacing.layout.contentMaxWidth) / 3;
  return (
    <View style={styles.container}>
      {recommendation && weights && <View style={styles.inset}><DetailReason recommendation={recommendation} weights={weights} /></View>}
      {loading && !recommendation && <ActivityIndicator color={theme.colors.primary} accessibilityLabel={ko.common.loading} />}
      {failed && (
        <View style={styles.inset}>
          <Text accessibilityLiveRegion="polite" style={styles.errorText}>{ko.common.dataError}</Text>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.retry}>
            <Text style={styles.retryText}>{ko.common.retry}</Text>
          </Pressable>
        </View>
      )}
      {similar.length > 0 && (
        <View style={styles.similar}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, styles.inset]}>{ko.detail.similarTitle}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
            {similar.map(item => <DetailPosterLink key={item.id} movie={item} width={cardWidth} />)}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', maxWidth: theme.spacing.layout.contentMaxWidth, alignSelf: 'center', gap: theme.spacing.layout.sectionGap },
  inset: { paddingHorizontal: theme.spacing.layout.screenHorizontal },
  sectionTitle: { ...theme.typography.subtitle, color: theme.colors.text },
  reasonCard: {
    backgroundColor: theme.colors.surface, padding: theme.spacing.xl,
    borderRadius: theme.spacing.radius.surface, borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.primary, gap: theme.spacing.lg,
  },
  reasonHeading: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  reasonText: { ...theme.typography.body, color: theme.colors.primary },
  contributions: { gap: theme.spacing.md },
  contribution: { gap: theme.spacing.xs },
  contributionHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.sm },
  componentLabel: { ...theme.typography.caption, color: theme.colors.textSecondary },
  componentValue: { ...theme.typography.caption, color: theme.colors.primary, fontVariant: ['tabular-nums'] },
  track: { height: theme.spacing.sm, borderRadius: theme.spacing.radius.circle, backgroundColor: theme.colors.border, overflow: 'hidden' },
  bar: { height: '100%', backgroundColor: theme.colors.primary, borderRadius: theme.spacing.radius.circle },
  similar: { gap: theme.spacing.lg },
  carousel: { ...theme.poster.carousel, paddingBottom: theme.spacing.xl },
  errorText: { ...theme.typography.body, color: theme.colors.textSecondary },
  retry: { minHeight: theme.spacing.xxxl, justifyContent: 'center', alignSelf: 'flex-start' },
  retryText: { ...theme.typography.label, color: theme.colors.primary },
});
