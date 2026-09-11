// HomeSection.tsx

import { FlatList, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronRight, X } from 'lucide-react-native';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import {
  HomeMovieCard, type HomeCollectionActions, type HomeMovieItem,
} from './HomeCard';
import type { MovieOpenAction } from './posterTransition';

const INITIAL_CARD_COUNT = 3;
const GRID_COLUMNS = 2;
const CAROUSEL_COLUMNS = 2;

export interface HomeShelf {
  readonly id: string;
  readonly title: string;
  readonly items: readonly HomeMovieItem[];
}

interface HomeSectionProps extends HomeCollectionActions {
  readonly section: HomeShelf;
  readonly onOpen: MovieOpenAction;
  readonly onMore: (sectionId: string) => void;
  readonly animate: boolean;
}

export function useHomeCardWidth(columns = CAROUSEL_COLUMNS): number {
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, theme.spacing.layout.contentMaxWidth);
  return (contentWidth - theme.spacing.poster.carouselInset * 2
    - theme.spacing.poster.gap * (columns - 1)) / columns;
}

export function HomeShelfHeading({ section, onMore }: {
  readonly section: HomeShelf;
  readonly onMore: (sectionId: string) => void;
}) {
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.headingText}>{section.title}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={ko.home.viewMore}
        accessibilityHint={section.title}
        onPress={() => onMore(section.id)}
        hitSlop={theme.spacing.sm}
        style={styles.more}
      >
        <Text style={styles.moreText}>{ko.home.viewMore}</Text>
        <ChevronRight
          size={theme.spacing.icon.small}
          color={theme.colors.textSecondary}
          strokeWidth={theme.spacing.icon.stroke}
        />
      </Pressable>
    </View>
  );
}

export function HomeSection({ section, onOpen, onMore, animate, ...collection }: HomeSectionProps) {
  const cardWidth = useHomeCardWidth();
  return (
    <View style={styles.section}>
      <HomeShelfHeading section={section} onMore={onMore} />
      <FlatList
        horizontal
        data={section.items}
        keyExtractor={item => String(item.movie.id)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.carousel}
        initialNumToRender={INITIAL_CARD_COUNT}
        removeClippedSubviews={false}
        extraData={{ ...collection, animate }}
        renderItem={({ item, index }) => (
          <HomeMovieCard
            item={item}
            width={cardWidth}
            index={index}
            animate={animate && index < INITIAL_CARD_COUNT}
            onOpen={onOpen}
            {...collection}
          />
        )}
        ListEmptyComponent={<Text style={styles.empty}>{ko.search.emptyTitle}</Text>}
      />
    </View>
  );
}

interface HomeMoreProps extends HomeCollectionActions {
  readonly section: HomeShelf | undefined;
  readonly onClose: () => void;
  readonly onOpen: MovieOpenAction;
}

export function HomeMore({ section, onClose, onOpen, ...collection }: HomeMoreProps) {
  const cardWidth = useHomeCardWidth(GRID_COLUMNS);
  const openMovie: MovieOpenAction = (movieId, origin) => { onClose(); onOpen(movieId, origin); };
  return (
    <Modal
      visible={section !== undefined}
      animationType="none"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.modalScreen}>
        <View style={styles.modalContent} accessibilityViewIsModal>
          <View style={styles.modalHeading}>
            <Text accessibilityRole="header" style={styles.modalTitle}>{section?.title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={ko.common.close}
              onPress={onClose}
              hitSlop={theme.spacing.sm}
              style={styles.close}
            >
              <X color={theme.colors.primary} size={theme.spacing.icon.normal}
                strokeWidth={theme.spacing.icon.stroke} />
            </Pressable>
          </View>
          <FlatList
            key={section?.id}
            data={section?.items}
            numColumns={GRID_COLUMNS}
            keyExtractor={item => String(item.movie.id)}
            contentContainerStyle={styles.grid}
            columnWrapperStyle={styles.gridRow}
            extraData={collection}
            renderItem={({ item }) => (
              <HomeMovieCard item={item} width={cardWidth} onOpen={openMovie} {...collection} />
            )}
            ListEmptyComponent={<Text style={styles.empty}>{ko.search.emptyTitle}</Text>}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  section: { gap: theme.spacing.xs },
  heading: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
  },
  headingText: {
    ...theme.typography.subtitle, color: theme.colors.text, flex: theme.spacing.layout.flex,
  },
  more: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xxs,
    minHeight: theme.spacing.poster.favoriteSize,
  },
  moreText: { ...theme.typography.caption, color: theme.colors.textSecondary },
  carousel: {
    ...theme.poster.carousel, paddingTop: theme.spacing.md, paddingBottom: theme.spacing.xl,
  },
  empty: { ...theme.typography.body, color: theme.colors.textSecondary },
  modalScreen: { flex: theme.spacing.layout.flex, backgroundColor: theme.colors.background },
  modalContent: {
    flex: theme.spacing.layout.flex, width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth, alignSelf: 'center',
  },
  modalHeading: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg,
    padding: theme.spacing.layout.screenHorizontal,
  },
  modalTitle: { ...theme.typography.title, color: theme.colors.text, flex: theme.spacing.layout.flex },
  close: {
    width: theme.spacing.poster.favoriteSize, height: theme.spacing.poster.favoriteSize,
    borderRadius: theme.spacing.radius.circle, backgroundColor: theme.colors.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  grid: { padding: theme.spacing.poster.carouselInset, gap: theme.spacing.xl },
  gridRow: { gap: theme.spacing.poster.gap },
});
