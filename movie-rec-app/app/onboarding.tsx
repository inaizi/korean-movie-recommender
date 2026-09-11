// app/onboarding.tsx

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';

import { OnboardingDeck } from '../src/components/OnboardingDeck';
import { OnboardingCompletion, OnboardingError } from '../src/components/OnboardingFeedback';
import { getCatalog, loadCatalog } from '../src/data/catalog';
import type { Movie } from '../src/data/types';
import { ko } from '../src/i18n/ko';
import { useUserStore } from '../src/store/userStore';
import { theme } from '../src/theme';

const SAMPLE_SIZE = 15;
const POPULAR_POOL_SIZE = 200;
const MINIMUM_GENRES = 8;

export function sampleOnboardingMovies(movies: readonly Movie[]): readonly Movie[] {
  const popular = [...movies]
    .sort((left, right) => right.ratingCount - left.ratingCount || left.id - right.id)
    .slice(0, POPULAR_POOL_SIZE);
  const genreIds = [...new Set(popular.flatMap(movie => movie.genreIds))];
  const strata = genreIds.map(genreId => popular.filter(movie => movie.genreIds.includes(genreId)));
  let selected: readonly Movie[] = [];
  while (selected.length < Math.min(SAMPLE_SIZE, popular.length)) {
    const round = strata.reduce<readonly Movie[]>((result, stratum) => {
      if (result.length >= SAMPLE_SIZE) return result;
      const next = stratum.find(movie => !result.some(item => item.id === movie.id));
      return next ? [...result, next] : result;
    }, selected);
    if (round.length === selected.length) break;
    selected = round;
  }
  return selected;
}

function useOnboardingCatalog() {
  const [movies, setMovies] = useState<readonly Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hydrate = useUserStore(state => state.hydrate);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    void Promise.all([loadCatalog(), hydrate()]).then(() => {
      const sampled = sampleOnboardingMovies(getCatalog().movies);
      const coverage = new Set(sampled.flatMap(movie => movie.genreIds)).size;
      if (sampled.length !== SAMPLE_SIZE || coverage < MINIMUM_GENRES) {
        throw new Error(ko.common.dataError);
      }
      if (active) setMovies(sampled);
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [attempt, hydrate]);
  return { movies, loading, error, retry: () => setAttempt(value => value + 1) };
}

function useOnboardingSession(movies: readonly Movie[]) {
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState(false);
  const saving = useRef(false);
  const rate = useUserStore(state => state.rate);
  const record = useCallback(async (movieId: number, score: number | null) => {
    if (saving.current || movies[current]?.id !== movieId) return false;
    if (score !== null && (!Number.isFinite(score) || score < 0.5 || score > 5)) return false;
    saving.current = true;
    setError(false);
    try {
      if (score !== null) await rate(movieId, score);
      setCurrent(value => value + 1);
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      saving.current = false;
    }
  }, [current, movies, rate]);
  return { current, error, record };
}

function OnboardingProgress({ current, total }: { current: number; total: number }) {
  return (
    <View style={styles.progressSection}>
      <View style={styles.progressHeading}>
        <Text style={styles.progressLabel}>{ko.profile.onboardingProgressLabel}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.progressLabel}>
          {ko.onboarding.progress(current, total)}
        </Text>
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel={ko.profile.onboardingProgressLabel}
        accessibilityValue={{ min: 0, max: total, now: current }} style={styles.track}>
        <View style={[styles.progressFill, { width: `${total ? current / total * 100 : 0}%` }]} />
      </View>
    </View>
  );
}

function OnboardingContent({ scrollRef }: { readonly scrollRef: RefObject<ScrollView | null> }) {
  const catalog = useOnboardingCatalog();
  const session = useOnboardingSession(catalog.movies);
  const router = useRouter();
  if (catalog.loading) {
    return <View style={styles.loading}>
      <ActivityIndicator color={theme.colors.primary} />
      <Text style={styles.instruction}>{ko.common.loading}</Text>
    </View>;
  }
  if (catalog.error) return <OnboardingError onRetry={catalog.retry} />;
  if (session.current === catalog.movies.length) {
    return <OnboardingCompletion onComplete={() => router.replace('/(tabs)')} />;
  }
  return (
    <View style={styles.content}>
      <OnboardingProgress current={session.current} total={catalog.movies.length} />
      <Text style={styles.gestureInstruction}>{ko.onboarding.instruction}</Text>
      {session.error && <Text accessibilityRole="alert" style={styles.error}>{ko.common.dataError}</Text>}
      <OnboardingDeck key={catalog.movies[session.current].id}
        movies={catalog.movies.slice(session.current, session.current + 3)} onRecord={session.record}
        scrollRef={scrollRef} />
    </View>
  );
}

export function OnboardingScreen() {
  const scrollRef = useRef<ScrollView>(null);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <Image source={require('../assets/images/onboarding_bg.png')}
        style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
      <SafeAreaView style={styles.screenArea}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scrollContent} bounces={false}
          contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
          <OnboardingContent scrollRef={scrollRef} />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.background,
  },
  screenArea: { flex: theme.spacing.layout.flex },
  scrollContent: {
    flexGrow: theme.spacing.layout.flex,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  content: {
    flex: theme.spacing.layout.flex,
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignSelf: 'center',
    gap: theme.spacing.lg,
  },
  progressSection: { gap: theme.spacing.sm },
  progressHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.lg,
  },
  progressLabel: { ...theme.typography.label, color: theme.colors.primary },
  track: {
    height: theme.spacing.xs,
    borderRadius: theme.spacing.radius.circle,
    backgroundColor: theme.colors.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
    borderRadius: theme.spacing.radius.circle,
  },
  instruction: { ...theme.typography.body, color: theme.colors.textSecondary },
  gestureInstruction: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
  },
  error: { ...theme.typography.caption, color: theme.colors.primary },
  loading: {
    flex: theme.spacing.layout.flex,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.lg,
  },
});

export default OnboardingScreen;
