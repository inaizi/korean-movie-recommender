// src/components/ProfileActions.tsx

import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Heart, RotateCcw, ScanEye, UserRound, type LucideIcon } from 'lucide-react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import type { ProfileDemoId } from './ProfileDemoProfiles';

const PRESETS = [
  { id: 'thriller', label: ko.profile.thrillerFan, Icon: ScanEye },
  { id: 'romance', label: ko.profile.romanceFan, Icon: Heart },
  { id: 'newUser', label: ko.profile.newUser, Icon: UserRound },
] as const;
const PRESS_SCALE = (theme.spacing.xxxl - theme.spacing.xxs) / theme.spacing.xxxl;
const SPRING = { ...theme.motion.spring.cardPress, reduceMotion: ReduceMotion.System };

export function confirmProfileDemo(id: ProfileDemoId, onConfirm: () => void): void {
  const clear = id === 'newUser';
  Alert.alert(ko.profile.demoDialogTitle,
    clear ? ko.profile.demoClearDialogBody : ko.profile.demoReplaceDialogBody, [
      { text: ko.profile.demoDialogCancel, style: 'cancel' },
      { text: clear ? ko.profile.demoClearConfirm : ko.profile.demoReplaceConfirm,
        style: 'destructive', onPress: onConfirm },
    ], { cancelable: true });
}

interface ActionButtonProps {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
  readonly Icon?: LucideIcon;
  readonly primary?: boolean;
}

function useProfilePress() {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return {
    animatedStyle,
    onPressIn: () => { scale.value = withSpring(PRESS_SCALE, SPRING); },
    onPressOut: () => { scale.value = withSpring(1, SPRING); },
  };
}

export function ProfileActionButton({ label, disabled = false, onPress, Icon, primary = false }: ActionButtonProps) {
  const { animatedStyle, onPressIn, onPressOut } = useProfilePress();

  return (
    <Animated.View style={animatedStyle}>
      <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ disabled }} disabled={disabled}
        onPress={onPress}
        onPressIn={onPressIn} onPressOut={onPressOut}
        style={[styles.button, primary && styles.primaryButton, disabled && styles.disabled]}>
        {Icon && <Icon color={primary ? theme.colors.surface : theme.colors.primary}
          size={theme.spacing.icon.small} strokeWidth={theme.spacing.icon.stroke} />}
        <Text style={[styles.buttonLabel, primary && styles.primaryLabel]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

function ProfileDemoChoice({ preset, busy, onSelect, divider }: {
  readonly preset: typeof PRESETS[number];
  readonly busy: boolean;
  readonly onSelect: (id: ProfileDemoId) => void;
  readonly divider: boolean;
}) {
  const { animatedStyle, onPressIn, onPressOut } = useProfilePress();
  const { id, label, Icon } = preset;
  return (
    <Animated.View style={[divider && styles.presetDivider, animatedStyle]}>
      <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityHint={ko.profile.demoConfirmationHint}
        accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => onSelect(id)}
        onPressIn={onPressIn} onPressOut={onPressOut}
        style={[styles.preset, busy && styles.disabled]}>
        <View style={styles.presetIcon}>
          <Icon size={theme.spacing.icon.normal} color={theme.colors.primary}
            strokeWidth={theme.spacing.icon.stroke} />
        </View>
        <Text style={styles.presetLabel}>{label}</Text>
        <ChevronRight size={theme.spacing.icon.small} color={theme.colors.textSecondary}
          strokeWidth={theme.spacing.icon.stroke} />
      </Pressable>
    </Animated.View>
  );
}

export function ProfileRecomputeAction({ busy, elapsedMs, onRecompute }: {
  readonly busy: boolean;
  readonly elapsedMs: number | null;
  readonly onRecompute: () => void;
}) {
  return (
    <View style={styles.recompute}>
      <ProfileActionButton label={ko.profile.recalculate} onPress={onRecompute}
        Icon={RotateCcw} primary disabled={busy} />
      {elapsedMs !== null && (
        <View accessibilityLiveRegion="polite" style={styles.timing}>
          <Text style={styles.caption}>{ko.profile.elapsedTimeLabel}</Text>
          <Text style={styles.elapsed}>{ko.profile.elapsedTime(Number(elapsedMs.toFixed(2)))}</Text>
        </View>
      )}
    </View>
  );
}

export function ProfileDemoSelector({ busy, onSelect }: {
  readonly busy: boolean;
  readonly onSelect: (id: ProfileDemoId) => void;
}) {
  return (
    <View style={styles.demoSection}>
      <View style={styles.demoHeading}>
        <Text accessibilityRole="header" style={styles.title}>{ko.profile.presetsTitle}</Text>
        <Text style={styles.description}>{ko.profile.presetsDescription}</Text>
      </View>
      <View style={styles.presets}>
        {PRESETS.map((preset, index) => (
          <ProfileDemoChoice key={preset.id} preset={preset} busy={busy} onSelect={onSelect} divider={index > 0} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: theme.spacing.xxxl,
    borderRadius: theme.spacing.radius.control,
    borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  primaryButton: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  buttonLabel: { ...theme.typography.label, color: theme.colors.primary, flexShrink: 1, textAlign: 'center' },
  primaryLabel: { color: theme.colors.surface },
  recompute: { gap: theme.spacing.md },
  timing: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    justifyContent: 'space-between', gap: theme.spacing.sm },
  caption: { ...theme.typography.caption, color: theme.colors.textSecondary },
  elapsed: { ...theme.typography.label, color: theme.colors.primary, fontVariant: ['tabular-nums'] },
  demoSection: { gap: theme.spacing.lg },
  demoHeading: { gap: theme.spacing.sm },
  title: { ...theme.typography.subtitle, color: theme.colors.text },
  description: { ...theme.typography.body, color: theme.colors.textSecondary },
  presets: { borderTopWidth: theme.spacing.border.divider, borderTopColor: theme.colors.border,
    borderBottomWidth: theme.spacing.border.divider, borderBottomColor: theme.colors.border },
  preset: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg,
    paddingVertical: theme.spacing.lg, minHeight: theme.spacing.tabBar.contentHeight },
  presetDivider: { borderTopWidth: theme.spacing.border.divider, borderTopColor: theme.colors.border },
  presetIcon: { width: theme.spacing.xxxl, height: theme.spacing.xxxl,
    borderRadius: theme.spacing.radius.control, backgroundColor: theme.colors.surface,
    alignItems: 'center', justifyContent: 'center' },
  presetLabel: { ...theme.typography.body, color: theme.colors.text, flex: 1 },
  disabled: { opacity: 0.5 },
});
