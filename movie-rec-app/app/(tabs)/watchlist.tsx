// app/(tabs)/watchlist.tsx

import { FlatList, StyleSheet, Text, View, type ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from 'expo-router/js-tabs';
import Animated, {
  Layout, LayoutAnimationConfig, SlideInLeft, SlideInRight, SlideOutLeft, SlideOutRight,
  withTiming, type ExitAnimationsValues,
} from 'react-native-reanimated';

import { useSearchCatalog } from '../../src/components/SearchCatalog';
import { SearchFeedback } from '../../src/components/SearchResults';
import { WatchControls, WatchEmpty } from '../../src/components/WatchControls';
import { useWatchLibrary } from '../../src/components/WatchLibrary';
import { WatchRow } from '../../src/components/WatchRow';
import { ko } from '../../src/i18n/ko';
import { theme } from '../../src/theme';

const ROW_LAYOUT = Layout.duration(theme.motion.duration.normal);
const SLIDE_IN_RIGHT = SlideInRight.duration(theme.motion.duration.normal);
const SLIDE_IN_LEFT = SlideInLeft.duration(theme.motion.duration.normal);
const SLIDE_OUT_RIGHT = SlideOutRight.duration(theme.motion.duration.normal);
const SLIDE_OUT_LEFT = SlideOutLeft.duration(theme.motion.duration.normal);

type WatchLibraryState = ReturnType<typeof useWatchLibrary>;

function collapseRow(values: ExitAnimationsValues) {
  'worklet';
  return {
    initialValues: { height: values.currentHeight, opacity: 1 },
    animations: {
      height: withTiming(0, { duration: theme.motion.duration.normal }),
      opacity: withTiming(0, { duration: theme.motion.duration.fast }),
    },
  };
}

export function WatchListCell({ children, style, onLayout }: ViewProps) {
  return (
    <Animated.View
      collapsable={false}
      style={[style, styles.cell]}
      onLayout={onLayout}
      layout={ROW_LAYOUT}
      exiting={collapseRow}
    >
      {children}
    </Animated.View>
  );
}

export function WatchMovieList({ library, bottomInset }: {
  readonly library: WatchLibraryState;
  readonly bottomInset: number;
}) {
  const { navigation, movies, ratings, selection, removal, selectedIds } = library;
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      <FlatList
        data={movies}
        keyExtractor={movie => String(movie.id)}
        CellRendererComponent={WatchListCell}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.list, { paddingBottom: bottomInset + theme.spacing.xl }]}
        ListEmptyComponent={<WatchEmpty tab={navigation.tab} />}
        onScrollBeginDrag={library.closeSwipeable}
        renderItem={({ item }) => (
          <WatchRow
            tab={navigation.tab}
            movie={item}
            rating={ratings.get(item.id)}
            selecting={selection.selecting}
            selected={selectedIds.includes(item.id)}
            busy={removal.busy}
            onSelect={selection.toggle}
            onLongPress={selection.begin}
            onSwipeOpen={library.onSwipeOpen}
            onRemove={id => { void removal.remove([id]); }}
          />
        )}
      />
    </LayoutAnimationConfig>
  );
}

export function WatchContent({ library, bottomInset }: {
  readonly library: WatchLibraryState;
  readonly bottomInset: number;
}) {
  const { navigation } = library;
  const entering = navigation.tab === 'rated' ? SLIDE_IN_RIGHT : SLIDE_IN_LEFT;
  const exiting = navigation.tab === 'saved' ? SLIDE_OUT_LEFT : SLIDE_OUT_RIGHT;
  return (
    <View style={styles.viewport}>
      <Animated.View
        key={navigation.tab}
        style={StyleSheet.absoluteFill}
        entering={navigation.animated ? entering : undefined}
        exiting={exiting}
      >
        <WatchMovieList library={library} bottomInset={bottomInset} />
      </Animated.View>
    </View>
  );
}

export function WatchlistScreen() {
  const data = useSearchCatalog();
  const bottomInset = useBottomTabBarHeight();
  const library = useWatchLibrary(data.catalog);
  const { navigation, movies, selection, removal, selectedIds } = library;
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.content}>
        <Text accessibilityRole="header" style={styles.heading}>{ko.tabs.watchlist}</Text>
        <WatchControls
          tab={navigation.tab}
          busy={removal.busy}
          selecting={selection.selecting}
          selectedCount={selectedIds.length}
          totalCount={movies.length}
          onTabChange={library.changeTab}
          onCancel={selection.clear}
          onRemove={() => { void library.removeSelected(); }}
        />
        {!data.ready ? (
          <SearchFeedback error={data.error} loading={!data.error} retry={data.retry} />
        ) : <WatchContent library={library} bottomInset={bottomInset} />}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.background,
  },
  content: {
    flex: theme.spacing.layout.flex,
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignSelf: 'center',
  },
  heading: {
    ...theme.typography.display,
    color: theme.colors.text,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.layout.screenTop,
    paddingBottom: theme.spacing.xl,
  },
  viewport: {
    flex: theme.spacing.layout.flex,
    overflow: 'hidden',
  },
  list: {
    flexGrow: theme.spacing.layout.flex,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingTop: theme.spacing.md,
  },
  cell: { overflow: 'hidden' },
});

export default WatchlistScreen;
