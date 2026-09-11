// src/components/SearchControls.tsx

import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import type { SearchSort } from './SearchCatalog';

const SORT_OPTIONS = [
  { value: 'recommended', label: ko.search.sortRecommended },
  { value: 'rating', label: ko.search.sortRating },
  { value: 'recent', label: ko.search.sortNewest },
] as const;
const SELECTED_SCALE = 1.05;

interface SearchControlsProps {
  readonly query: string;
  readonly genres: readonly string[];
  readonly selectedGenres: readonly string[];
  readonly sort: SearchSort;
  readonly onQueryChange: (query: string) => void;
  readonly onGenreToggle: (genre: string) => void;
  readonly onSortChange: (sort: SearchSort) => void;
}

export function SearchField({ query, onQueryChange }: Pick<
  SearchControlsProps, 'query' | 'onQueryChange'
>) {
  const input = useRef<TextInput>(null);
  return (
    <View style={styles.field}>
      <Search color={theme.colors.primary} size={theme.spacing.icon.normal} />
      <TextInput
        ref={input}
        value={query}
        onChangeText={onQueryChange}
        placeholder={ko.search.placeholder}
        placeholderTextColor={theme.colors.textSecondary}
        accessibilityLabel={ko.search.placeholder}
        selectionColor={theme.colors.accent}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      {query.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ko.common.close}
          hitSlop={theme.spacing.sm}
          style={styles.clear}
          onPress={() => { onQueryChange(''); input.current?.focus(); }}
        >
          <X color={theme.colors.textSecondary} size={theme.spacing.icon.small} />
        </Pressable>
      )}
    </View>
  );
}

export function SearchGenreChip({ genre, selected, onPress }: {
  readonly genre: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const handlePress = () => {
    scale.value = withSpring(SELECTED_SCALE, theme.motion.spring.star, finished => {
      if (finished) scale.value = withSpring(1, theme.motion.spring.cardPress);
    });
    onPress();
  };
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected }}
        onPress={handlePress}
        style={[styles.chip, selected && styles.selectedChip]}
      >
        <Text style={[styles.chipText, selected && styles.selectedChipText]}>{genre}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function SearchControls(props: SearchControlsProps) {
  return (
    <View style={styles.controls}>
      <View style={styles.inset}>
        <SearchField query={props.query} onQueryChange={props.onQueryChange} />
        <View style={styles.genreHeading}>
          <SlidersHorizontal color={theme.colors.textSecondary} size={theme.spacing.icon.small} />
          <Text style={styles.filterLabel}>{ko.search.genreFilterTitle}</Text>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
        {props.genres.map(genre => (
          <SearchGenreChip key={genre} genre={genre}
            selected={props.selectedGenres.includes(genre)}
            onPress={() => props.onGenreToggle(genre)} />
        ))}
      </ScrollView>
      <View style={styles.sortRow} accessibilityRole="tablist">
        {SORT_OPTIONS.map(option => (
          <Pressable key={option.value} accessibilityRole="tab"
            accessibilityState={{ selected: props.sort === option.value }}
            onPress={() => props.onSortChange(option.value)}
            style={[styles.sort, props.sort === option.value && styles.selectedSort]}>
            <Text style={[styles.sortText, props.sort === option.value && styles.selectedSortText]}>
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { backgroundColor: theme.colors.background, gap: theme.spacing.xs },
  inset: { paddingHorizontal: theme.spacing.layout.screenHorizontal },
  field: {
    ...theme.surface,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.spacing.radius.control,
    borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.border,
    paddingLeft: theme.spacing.lg,
    paddingRight: theme.spacing.sm,
    minHeight: theme.spacing.xxxl + theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  input: {
    ...theme.typography.body,
    flex: theme.spacing.layout.flex,
    color: theme.colors.text,
    paddingVertical: theme.spacing.md,
    minWidth: theme.spacing.none,
  },
  clear: { padding: theme.spacing.md, borderRadius: theme.spacing.radius.circle },
  genreHeading: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm,
    marginTop: theme.spacing.xl, marginBottom: theme.spacing.xs,
  },
  filterLabel: { ...theme.typography.label, color: theme.colors.textSecondary },
  chips: {
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingVertical: theme.spacing.sm,
  },
  chip: {
    borderRadius: theme.spacing.radius.circle,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    minHeight: theme.spacing.xxxl - theme.spacing.xs,
    justifyContent: 'center',
  },
  selectedChip: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  chipText: { ...theme.typography.label, color: theme.colors.textSecondary },
  selectedChipText: { color: theme.colors.text },
  sortRow: {
    flexDirection: 'row', gap: theme.spacing.xl,
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    marginTop: theme.spacing.sm,
  },
  sort: { paddingVertical: theme.spacing.md, borderBottomWidth: theme.spacing.border.divider,
    borderBottomColor: theme.colors.transparent },
  selectedSort: { borderBottomColor: theme.colors.primary },
  sortText: { ...theme.typography.label, color: theme.colors.textSecondary },
  selectedSortText: { color: theme.colors.primary },
});
