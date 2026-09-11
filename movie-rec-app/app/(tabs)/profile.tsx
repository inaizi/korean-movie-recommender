// app/(tabs)/profile.tsx

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import { RotateCcw } from 'lucide-react-native';

import {
  confirmProfileDemo, ProfileActionButton, ProfileDemoSelector, ProfileRecomputeAction,
} from '../../src/components/ProfileActions';
import { PROFILE_DEMO_RATINGS, type ProfileDemoId } from '../../src/components/ProfileDemoProfiles';
import { ProfileDiversitySlider } from '../../src/components/ProfileDiversitySlider';
import {
  commitProfileLambda, initializeProfileRecommendations, profileInsights,
  recomputeProfileRecommendations, resetProfileRecommendations, useProfileRecommendations,
} from '../../src/components/ProfileRecommendations';
import { ProfileGenreChart, ProfileSummaryCard } from '../../src/components/ProfileVisualizations';
import { ProfileWeightsPanel } from '../../src/components/ProfileWeightsPanel';
import { ko } from '../../src/i18n/ko';
import { useUserStore } from '../../src/store/userStore';
import { theme } from '../../src/theme';

function useProfileActions() {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const inFlight = useRef(false);
  const run = async (operation: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    try {
      await operation();
    } catch {
      Alert.alert(ko.common.dataError, undefined, [{ text: ko.common.confirm }]);
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  };
  const recompute = () => void run(async () => {
    if (useProfileRecommendations.getState().ready) await recomputeProfileRecommendations();
    else await initializeProfileRecommendations();
  });
  const selectDemo = (id: ProfileDemoId) => confirmProfileDemo(id, () => void run(async () => {
    await useUserStore.getState().loadDemoProfile(PROFILE_DEMO_RATINGS[id]);
    await useUserStore.getState().completeOnboarding();
    await recomputeProfileRecommendations();
    router.replace('/(tabs)');
  }));
  const confirmReset = () => Alert.alert(ko.profile.resetDialogTitle, ko.profile.resetDialogBody, [
    { text: ko.profile.resetDialogCancel, style: 'cancel' },
    { text: ko.profile.resetDialogConfirm, style: 'destructive', onPress: () => void run(async () => {
      await resetProfileRecommendations();
      router.replace('/onboarding');
    }) },
  ]);
  return { working, recompute, selectDemo, confirmReset,
    commitLambda: (lambda: number) => void run(() => commitProfileLambda(lambda)) };
}

function ProfileStatus({ loading, onRetry }: {
  readonly loading: boolean;
  readonly onRetry: () => void;
}) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.status}>
      {loading && <ActivityIndicator color={theme.colors.primary} />}
      <Text style={styles.description}>{loading ? ko.common.loading : ko.common.dataError}</Text>
      {!loading && <ProfileActionButton label={ko.common.retry} onPress={onRetry} />}
    </View>
  );
}

function useProfileContent() {
  const state = useProfileRecommendations();
  const user = useUserStore();
  const actions = useProfileActions();
  const busy = actions.working || state.busy;
  const insights = useMemo(() => {
    if (!state.catalog || !state.engine) return null;
    try {
      return profileInsights(state.engine, user);
    } catch {
      return null;
    }
  }, [state.catalog, state.engine, user]);

  useEffect(() => {
    void initializeProfileRecommendations().catch(() => undefined);
  }, []);

  return { state, user, actions, busy, insights };
}

function ProfileContent({ onDraggingChange }: {
  readonly onDraggingChange: (dragging: boolean) => void;
}) {
  const { state, user, actions, busy, insights } = useProfileContent();
  if (!state.ready || !state.catalog || state.lambda === null || !insights) {
    return <ProfileStatus loading={state.busy} onRetry={actions.recompute} />;
  }
  return (
    <>
      <ProfileSummaryCard ratings={user.ratings} transitionCount={state.catalog.defaults.weightTransitionN} />
      <ProfileGenreChart affinities={insights.genres} hasRatings={user.ratings.size > 0} />
      <ProfileWeightsPanel weights={insights.weights} ratings={user.ratings} />
      <View style={styles.controls}>
        <ProfileDiversitySlider value={state.lambda} disabled={busy} onCommit={actions.commitLambda}
          onDraggingChange={onDraggingChange} />
        <ProfileRecomputeAction busy={busy} elapsedMs={state.elapsedMs} onRecompute={actions.recompute} />
        {state.error && <Text accessibilityRole="alert" style={styles.description}>{ko.common.dataError}</Text>}
      </View>
      <ProfileDemoSelector busy={busy} onSelect={actions.selectDemo} />
      <View style={styles.footer}>
        <ProfileActionButton label={ko.profile.reset} Icon={RotateCcw}
          disabled={busy} onPress={actions.confirmReset} />
        <Text style={styles.attribution}>{ko.profile.dataSource}</Text>
      </View>
    </>
  );
}

export function ProfileScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  const [dragging, setDragging] = useState(false);
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentInsetAdjustmentBehavior="never" scrollEnabled={!dragging}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + theme.spacing.xl }]}>
        <View style={styles.page}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>{ko.tabs.profile}</Text>
            <Text style={styles.description}>{ko.detail.ratingHint}</Text>
          </View>
          <ProfileContent onDraggingChange={setDragging} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.background,
  },
  content: {
    flexGrow: theme.spacing.layout.flex,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.layout.screenTop,
  },
  page: {
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignSelf: 'center',
    gap: theme.spacing.layout.sectionGap,
  },
  heading: { gap: theme.spacing.sm },
  title: {
    ...theme.typography.display,
    color: theme.colors.text,
  },
  description: {
    ...theme.typography.body,
    color: theme.colors.textSecondary,
  },
  controls: { gap: theme.spacing.xl },
  footer: { gap: theme.spacing.xl, paddingTop: theme.spacing.sm },
  attribution: { ...theme.typography.caption, color: theme.colors.textSecondary, textAlign: 'center' },
  status: { gap: theme.spacing.lg, paddingVertical: theme.spacing.xl },
});

export default ProfileScreen;
