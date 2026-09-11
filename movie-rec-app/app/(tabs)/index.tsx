// app/(tabs)/index.tsx

import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import { RefreshCw } from 'lucide-react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

import appConfig from '../../app.json';
import { HomeFeatured } from '../../src/components/HomeFeatured';
import { HomeEmpty, HomeLoadError, HomeLoading } from '../../src/components/HomeLoading';
import { HomeMore, HomeSection } from '../../src/components/HomeSection';
import { useHomePress, useHomeWatchlist } from '../../src/components/HomeCard';
import { useHomeCatalog, useHomeRecommendations } from '../../src/components/HomeRecommendations';
import { ko as translations } from '../../src/i18n/ko';
import { useUserStore } from '../../src/store/userStore';
import { theme } from '../../src/theme';
import { posterRouteParams, type MovieOpenAction } from '../../src/components/posterTransition';

const ko = { ...translations, appName: appConfig.expo.name };

export function HomeHeader({ updated, onRefresh }: {
  readonly updated: boolean;
  readonly onRefresh: () => void;
}) {
  const { animatedStyle, onPressIn, onPressOut } = useHomePress();
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.appName}>{ko.appName}</Text>
      {updated && (
        <Animated.View style={animatedStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={ko.home.profileUpdated}
            accessibilityHint={ko.profile.recalculate}
            accessibilityLiveRegion="polite"
            onPress={onRefresh}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            style={styles.updateBadge}
          >
            <RefreshCw
              color={theme.colors.primary}
              size={theme.spacing.icon.small}
              strokeWidth={theme.spacing.icon.stroke}
            />
            <Text style={styles.updateText}>{ko.home.profileUpdated}</Text>
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}

function useHomeEntrance(ready: boolean) {
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    if (!ready || !animate) return;
    const timer = setTimeout(
      () => setAnimate(false), theme.motion.duration.slow + theme.motion.duration.normal,
    );
    return () => clearTimeout(timer);
  }, [ready, animate]);
  return { animate, finishEntrance: () => setAnimate(false) };
}

function useHomeScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  const router = useRouter();
  const profileVersion = useUserStore(state => state.profileVersion);
  const [acknowledgedVersion, setAcknowledgedVersion] = useState(profileVersion);
  const [refreshSequence, setRefreshSequence] = useState(0);
  const [expandedSection, setExpandedSection] = useState<string>();
  const { catalog, failed: catalogFailed, retry } = useHomeCatalog();
  const { data, failed: engineFailed } = useHomeRecommendations(catalog, profileVersion, refreshSequence);
  const collection = useHomeWatchlist();
  const { animate, finishEntrance } = useHomeEntrance(data !== undefined);
  const scrollY = useSharedValue<number>(theme.spacing.none);
  const onScroll = useAnimatedScrollHandler(event => { scrollY.value = event.contentOffset.y; });
  const openMovie = useCallback<MovieOpenAction>((movieId, origin) => router.push({
    pathname: '/movie/[id]', params: posterRouteParams(movieId, origin),
  }), [router]);
  const refresh = () => {
    finishEntrance();
    setRefreshSequence(current => current + 1);
    setAcknowledgedVersion(profileVersion);
  };
  const showMore = (sectionId: string) => {
    finishEntrance();
    setExpandedSection(sectionId);
  };
  const failed = catalogFailed || engineFailed;
  const selectedSection = data?.sections.find(section => section.id === expandedSection);
  return {
    tabBarHeight, router, profileVersion, acknowledgedVersion, data, collection, animate,
    scrollY, onScroll, openMovie, refresh, showMore, failed, selectedSection, retry,
    finishEntrance, closeMore: () => setExpandedSection(undefined),
  };
}

export function HomeScreen() {
  const {
    tabBarHeight, router, profileVersion, acknowledgedVersion, data, collection, animate,
    scrollY, onScroll, openMovie, refresh, showMore, failed, selectedSection, retry,
    finishEntrance, closeMore,
  } = useHomeScreen();
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.page}>
        <HomeHeader updated={profileVersion !== acknowledgedVersion} onRefresh={refresh} />
        <Animated.ScrollView
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
          onScroll={onScroll}
          onScrollBeginDrag={finishEntrance}
          contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + theme.spacing.xl }]}
        >
          {failed ? <HomeLoadError onRetry={retry} /> : !data ? <HomeLoading /> : (
            <>
              {data.featured ? (
                <HomeFeatured item={data.featured} scrollY={scrollY} onOpen={openMovie} {...collection} />
              ) : <HomeEmpty onSearch={() => router.push('/(tabs)/search')} />}
              {data.sections.map((section, index) => (
                <HomeSection
                  key={section.id}
                  section={section}
                  onOpen={openMovie}
                  onMore={showMore}
                  animate={animate && index === 0}
                  {...collection}
                />
              ))}
            </>
          )}
        </Animated.ScrollView>
      </View>
      <HomeMore
        section={selectedSection}
        onClose={closeMore}
        onOpen={openMovie}
        {...collection}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: theme.spacing.layout.flex, backgroundColor: theme.colors.background },
  page: {
    flex: theme.spacing.layout.flex, width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth, alignSelf: 'center',
  },
  header: {
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.xl, paddingBottom: theme.spacing.lg,
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    justifyContent: 'space-between', gap: theme.spacing.sm,
  },
  appName: { ...theme.typography.title, color: theme.colors.primary, flexShrink: theme.spacing.layout.flex },
  updateBadge: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm,
    borderRadius: theme.spacing.radius.circle, borderColor: theme.colors.border,
    borderWidth: theme.spacing.border.divider, backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm,
    minHeight: theme.spacing.poster.favoriteSize,
  },
  updateText: { ...theme.typography.caption, color: theme.colors.primary },
  content: {
    flexGrow: theme.spacing.layout.flex,
    paddingTop: theme.spacing.md, gap: theme.spacing.layout.sectionGap,
  },
});

export default HomeScreen;
