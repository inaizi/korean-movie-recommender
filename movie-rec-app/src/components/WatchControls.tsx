// src/components/WatchControls.tsx

import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowRight, Trash2, X } from 'lucide-react-native';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import type { WatchTab } from './WatchLibrary';
import { watchRemovalColor } from './WatchRow';
import { StateIllustration } from './StateIllustration';

const TABS = [
  { value: 'saved', label: ko.watchlist.savedTab },
  { value: 'rated', label: ko.watchlist.ratedTab },
] as const;

interface WatchControlsProps {
  readonly tab: WatchTab;
  readonly busy: boolean;
  readonly selecting: boolean;
  readonly selectedCount: number;
  readonly totalCount: number;
  readonly onTabChange: (tab: WatchTab) => void;
  readonly onCancel: () => void;
  readonly onRemove: () => void;
}

export function WatchControls(props: WatchControlsProps) {
  const removalLabel = props.tab === 'saved' ? ko.watchlist.removeSaved : ko.watchlist.removeRated;
  return (
    <View style={styles.controls}>
      <View accessibilityRole="tablist" style={styles.segments}>
        {TABS.map(tab => (
          <Pressable key={tab.value} accessibilityRole="tab"
            accessibilityState={{ selected: props.tab === tab.value, disabled: props.busy }}
            disabled={props.busy} onPress={() => props.onTabChange(tab.value)}
            style={[styles.segment, props.tab === tab.value && styles.activeSegment]}>
            <Text style={[styles.segmentText, props.tab === tab.value && styles.activeSegmentText]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {props.selecting && (
        <View style={styles.selectionBar}>
          <Pressable accessibilityRole="button" accessibilityLabel={ko.common.cancel}
            disabled={props.busy} onPress={props.onCancel} style={styles.cancel}>
            <X color={theme.colors.textSecondary} size={theme.spacing.icon.small} />
            <Text style={styles.cancelText}>{ko.common.cancel}</Text>
          </Pressable>
          <Text style={styles.count} accessibilityLiveRegion="polite">
            {ko.onboarding.progress(props.selectedCount, props.totalCount)}
          </Text>
          <Pressable accessibilityRole="button" disabled={props.busy || props.selectedCount === 0}
            accessibilityLabel={removalLabel}
            accessibilityHint={props.tab === 'rated' ? ko.watchlist.removeRatingsHint : undefined}
            accessibilityState={{ disabled: props.busy || props.selectedCount === 0, busy: props.busy }}
            onPress={props.onRemove}
            style={[styles.bulkRemove, props.selectedCount === 0 && styles.disabledRemove]}>
            {props.busy ? <ActivityIndicator color={theme.colors.surface} />
              : <Trash2 color={theme.colors.surface} size={theme.spacing.icon.small} />}
            <Text style={styles.bulkRemoveText}>{removalLabel}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function WatchEmpty({ tab }: { readonly tab: WatchTab }) {
  const saved = tab === 'saved';
  return (
    <View style={styles.empty}>
      <StateIllustration kind={saved ? 'watchlist' : 'ratings'} />
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        {saved ? ko.watchlist.savedEmptyTitle : ko.watchlist.ratedEmptyTitle}
      </Text>
      <Text style={styles.emptySubtitle}>
        {saved ? ko.watchlist.savedEmptySubtitle : ko.watchlist.ratedEmptySubtitle}
      </Text>
      <Pressable accessibilityRole="button" style={styles.emptyAction}
        onPress={() => router.navigate(saved ? '/(tabs)' : '/(tabs)/search')}>
        <Text style={styles.emptyActionText}>
          {saved ? ko.watchlist.savedEmptyAction : ko.watchlist.ratedEmptyAction}
        </Text>
        <ArrowRight color={theme.colors.surface} size={theme.spacing.icon.small} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  controls: {
    paddingHorizontal: theme.spacing.layout.screenHorizontal,
    paddingBottom: theme.spacing.md,
    gap: theme.spacing.lg,
  },
  segments: {
    flexDirection: 'row',
    borderRadius: theme.spacing.radius.control,
    borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.border,
    padding: theme.spacing.xs,
    gap: theme.spacing.xs,
  },
  segment: {
    flex: theme.spacing.layout.flex,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    borderRadius: theme.spacing.radius.control,
  },
  activeSegment: { ...theme.surface, borderRadius: theme.spacing.radius.control },
  segmentText: { ...theme.typography.label, color: theme.colors.textSecondary },
  activeSegmentText: { color: theme.colors.primary },
  selectionBar: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  cancel: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, paddingVertical: theme.spacing.md },
  cancelText: { ...theme.typography.label, color: theme.colors.textSecondary },
  count: { ...theme.typography.caption, color: theme.colors.textSecondary, flex: theme.spacing.layout.flex, textAlign: 'center' },
  bulkRemove: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm,
    backgroundColor: watchRemovalColor, borderRadius: theme.spacing.radius.control,
    paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.md,
  },
  disabledRemove: { backgroundColor: theme.colors.textSecondary },
  bulkRemoveText: { ...theme.typography.label, color: theme.colors.surface },
  empty: {
    flexGrow: theme.spacing.layout.flex, alignItems: 'center', justifyContent: 'center',
    paddingVertical: theme.spacing.xxxl, paddingHorizontal: theme.spacing.sm, gap: theme.spacing.md,
  },
  emptyTitle: { ...theme.typography.subtitle, color: theme.colors.text, textAlign: 'center' },
  emptySubtitle: { ...theme.typography.body, color: theme.colors.textSecondary, textAlign: 'center' },
  emptyAction: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, marginTop: theme.spacing.lg,
    backgroundColor: theme.colors.primary, borderRadius: theme.spacing.radius.control,
    paddingHorizontal: theme.spacing.xl, paddingVertical: theme.spacing.lg,
  },
  emptyActionText: { ...theme.typography.label, color: theme.colors.surface },
});
