// src/components/DetailControls.tsx

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, Heart, MinusCircle, Star } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withSequence, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { z } from 'zod';

import { theme } from '../theme';
import { ko } from './DetailStory';

const STARS = [1, 2, 3, 4, 5] as const;
const STAR_SCALE = 1.3;
const ratingSchema = z.number().int().min(1).max(STARS.length);
const particleDirections = [{ x: -1, y: -1 }, { x: 0, y: -1.5 }, { x: 1, y: -1 }] as const;
type RatingSelection = { readonly value: number; readonly revision: number };

export function detailRatingAt(position: number, width: number): number {
  if (!Number.isFinite(position) || !Number.isFinite(width) || width <= 0) return 1;
  return Math.max(1, Math.min(5, Math.ceil(position / width * 5)));
}

function DetailStar({ value, rating, revision, onSelect }: {
  readonly value: number;
  readonly rating: number;
  readonly revision: number;
  readonly onSelect: (value: number) => void;
}) {
  const scale = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (revision === 0 || reduceMotion) return;
    scale.value = withSequence(withSpring(STAR_SCALE, theme.motion.spring.star),
      withSpring(1, theme.motion.spring.star));
  }, [reduceMotion, revision, scale]);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const fraction = Math.min(1, Math.max(0, rating - value + 1));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={ko.onboarding.progress(value, STARS.length)}
      accessibilityHint={ko.detail.ratingHint} accessibilityState={{ selected: rating === value }}
      onPress={() => onSelect(value)} style={styles.starButton}>
      <Animated.View pointerEvents="none" style={animatedStyle}>
        <Star size={theme.spacing.xxl} color={theme.colors.primary} strokeWidth={theme.spacing.icon.stroke} />
        <View style={[styles.starFill, { width: `${fraction * 100}%` }]}>
          <Star size={theme.spacing.xxl} color={theme.colors.primary} fill={theme.colors.primary}
            strokeWidth={theme.spacing.icon.stroke} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

function useRatingGesture(onSelect: (value: number) => void, onPreview: (value: number | null) => void) {
  const row = useRef<View>(null);
  const bounds = useRef({ left: 0, width: 0 });
  const measure = useCallback(() => {
    row.current?.measureInWindow((left, _top, width) => { bounds.current = { left, width }; });
  }, []);
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > theme.spacing.sm
      && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderMove: (_, gesture) => {
      onPreview(detailRatingAt(gesture.moveX - bounds.current.left, bounds.current.width));
    },
    onPanResponderRelease: (_, gesture) => {
      onSelect(detailRatingAt(gesture.moveX - bounds.current.left, bounds.current.width));
    },
    onPanResponderTerminate: () => onPreview(null),
    onPanResponderTerminationRequest: () => false,
  }), [onPreview, onSelect]);
  return { row, measure, responder };
}

export function DetailRating({ rating, onRate }: {
  readonly rating: number;
  readonly onRate: (value: number) => Promise<boolean>;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const [selection, setSelection] = useState<RatingSelection>({ value: 0, revision: 0 });
  const pending = useRef(0);
  const select = useCallback((value: number) => {
    const parsed = ratingSchema.safeParse(value);
    if (!parsed.success) return;
    const revision = pending.current + 1;
    pending.current = revision;
    setPreview(parsed.data);
    setSelection({ value: parsed.data, revision });
    void Haptics.selectionAsync().catch(() => undefined);
    const settle = () => {
      if (pending.current === revision) setPreview(null);
    };
    void onRate(parsed.data).then(settle, settle);
  }, [onRate]);
  const gesture = useRatingGesture(select, setPreview);
  return (
    <View style={styles.rating}>
      <Text style={styles.ratingPrompt}>{ko.detail.ratingPrompt}</Text>
      <View ref={gesture.row} collapsable={false} onLayout={gesture.measure}
        onTouchStart={gesture.measure} style={styles.starRow} {...gesture.responder.panHandlers}>
        {STARS.map(value => (
          <DetailStar key={value} value={value} rating={preview ?? rating} onSelect={select}
            revision={selection.value === value ? selection.revision : 0} />
        ))}
      </View>
      <Text style={styles.ratingHint}>{ko.detail.ratingHint}</Text>
    </View>
  );
}

function DetailParticle({ progress, direction }: {
  readonly progress: SharedValue<number>;
  readonly direction: { readonly x: number; readonly y: number };
}) {
  const reduceMotion = useReducedMotion();
  const style = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 0 : 1 - progress.value,
    transform: [
      { translateX: direction.x * theme.spacing.xl * progress.value },
      { translateY: direction.y * theme.spacing.xl * progress.value },
      { scale: 1 - progress.value },
    ],
  }));
  return <Animated.View pointerEvents="none" style={[styles.particle, style]} />;
}

export function DetailActions({ saved, blocked, onSave, onBlock }: {
  readonly saved: boolean;
  readonly blocked: boolean;
  readonly onSave: () => Promise<boolean>;
  readonly onBlock: () => Promise<boolean>;
}) {
  const [pending, setPending] = useState<'save' | 'block' | null>(null);
  const [optimisticSave, setOptimisticSave] = useState<boolean | null>(null);
  const particles = useSharedValue(1);
  const included = optimisticSave ?? saved;
  const save = async () => {
    if (pending !== null) return;
    setPending('save');
    setOptimisticSave(!saved);
    if (!saved) {
      particles.value = 0;
      particles.value = withTiming(1, { duration: theme.motion.duration.slow });
    }
    await onSave();
    setOptimisticSave(null);
    setPending(null);
  };
  const block = async () => {
    if (pending !== null || blocked) return;
    setPending('block');
    await onBlock();
    setPending(null);
  };
  return (
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: included, disabled: pending !== null }}
        disabled={pending !== null} onPress={() => { void save(); }} style={styles.saveButton}>
        <View style={styles.heart}>
          {particleDirections.map((direction, index) => <DetailParticle key={index} progress={particles} direction={direction} />)}
          <Heart size={theme.spacing.icon.normal} color={theme.colors.primary}
            fill={included ? theme.colors.primary : theme.colors.transparent} strokeWidth={theme.spacing.icon.stroke} />
        </View>
        <Text style={styles.actionText}>{included ? ko.detail.unsave : ko.detail.save}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: blocked, disabled: blocked || pending !== null }}
        disabled={blocked || pending !== null} onPress={() => { void block(); }} style={styles.blockButton}>
        {blocked
          ? <Check size={theme.spacing.icon.small} color={theme.colors.textSecondary} strokeWidth={theme.spacing.icon.stroke} />
          : <MinusCircle size={theme.spacing.icon.small} color={theme.colors.textSecondary} strokeWidth={theme.spacing.icon.stroke} />}
        <Text style={styles.blockText}>{blocked ? ko.detail.notInterestedSaved : ko.detail.notInterested}</Text>
      </Pressable>
    </View>
  );
}

export function DetailToast({ text }: { readonly text: string }) {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(true);
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(reduceMotion ? 1 : 0);
  const hold = theme.motion.duration.slow * 8;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(text);
    progress.value = reduceMotion ? 1 : withSequence(
      withTiming(1, { duration: theme.motion.duration.fast }),
      withDelay(hold, withTiming(0, { duration: theme.motion.duration.normal })),
    );
    const timer = setTimeout(() => setVisible(false),
      theme.motion.duration.fast + hold + theme.motion.duration.normal);
    return () => clearTimeout(timer);
  }, [hold, progress, reduceMotion, text]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduceMotion ? 0 : -theme.spacing.md * (1 - progress.value) }],
  }));
  if (!visible) return null;
  return (
    <Animated.View pointerEvents="none" accessibilityLiveRegion="polite" accessibilityRole="alert"
      style={[styles.toast, { top: insets.top + theme.spacing.xxxl + theme.spacing.sm }, style]}>
      <Text style={styles.toastText}>{text}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  rating: { gap: theme.spacing.sm, alignItems: 'center' },
  ratingPrompt: { ...theme.typography.label, color: theme.colors.text, textAlign: 'center' },
  ratingHint: { ...theme.typography.caption, color: theme.colors.textSecondary, textAlign: 'center' },
  starRow: { flexDirection: 'row', maxWidth: theme.spacing.xxxl * STARS.length, alignItems: 'center', alignSelf: 'center', width: '100%' },
  starButton: { flex: 1, minHeight: theme.spacing.xxxl, alignItems: 'center', justifyContent: 'center' },
  starFill: { position: 'absolute', top: 0, left: 0, bottom: 0, overflow: 'hidden' },
  actions: { gap: theme.spacing.sm },
  saveButton: {
    minHeight: theme.spacing.xxxl, paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg, flexDirection: 'row', justifyContent: 'center',
    alignItems: 'center', gap: theme.spacing.sm, backgroundColor: theme.colors.surface,
    borderWidth: theme.spacing.border.divider, borderColor: theme.colors.border,
    borderRadius: theme.spacing.radius.control,
  },
  heart: { width: theme.spacing.icon.normal, height: theme.spacing.icon.normal, alignItems: 'center', justifyContent: 'center' },
  actionText: { ...theme.typography.label, color: theme.colors.primary },
  blockButton: {
    minHeight: theme.spacing.xxxl, flexDirection: 'row', justifyContent: 'center',
    alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.sm,
  },
  blockText: { ...theme.typography.caption, color: theme.colors.textSecondary, flexShrink: 1 },
  particle: {
    position: 'absolute', width: theme.spacing.xs, height: theme.spacing.xs,
    borderRadius: theme.spacing.radius.circle, backgroundColor: theme.colors.primary,
  },
  toast: {
    ...theme.surface, position: 'absolute', left: theme.spacing.xl, right: theme.spacing.xl,
    maxWidth: theme.spacing.layout.contentMaxWidth, alignSelf: 'center',
    paddingHorizontal: theme.spacing.xl, paddingVertical: theme.spacing.lg,
    borderWidth: theme.spacing.border.divider, borderColor: theme.colors.border,
  },
  toastText: { ...theme.typography.label, color: theme.colors.primary, textAlign: 'center' },
});
