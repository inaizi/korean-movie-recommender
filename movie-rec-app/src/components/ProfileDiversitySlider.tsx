// src/components/ProfileDiversitySlider.tsx

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  ReduceMotion, useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';

export const PROFILE_LAMBDA_SCHEMA = { min: 0.5, max: 1, step: 0.01 } as const;
const HAPTIC_STEP = 0.05;
const THUMB_SIZE = theme.spacing.xxl;
const TOUCH_HEIGHT = theme.spacing.xxxl;
const RANGE = PROFILE_LAMBDA_SCHEMA.max - PROFILE_LAMBDA_SCHEMA.min;
const TICK_COUNT = Math.round(RANGE / HAPTIC_STEP);
const SPRING = { ...theme.motion.spring.cardPress, reduceMotion: ReduceMotion.System };

export function parseProfileLambda(value: number): number {
  const { min, max, step } = PROFILE_LAMBDA_SCHEMA;
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(ko.common.dataError);
  }
  return Number((Math.round(value / step) * step).toFixed(2));
}

interface SliderProps {
  readonly value: number;
  readonly disabled: boolean;
  readonly onCommit: (value: number) => void;
  readonly onDraggingChange: (dragging: boolean) => void;
}

function useSliderGesture({ value, disabled, onCommit, onDraggingChange }: SliderProps) {
  const [draft, setDraft] = useState(value);
  const [width, setWidth] = useState(0);
  const selected = useRef(value);
  const lastTick = useRef(Math.round(value / HAPTIC_STEP));
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!disabled) { setDraft(value); selected.current = value; }
  }, [disabled, value]);
  useEffect(() => () => onDraggingChange(false), [onDraggingChange]);

  const update = (next: number) => {
    const parsed = parseProfileLambda(next);
    const tick = Math.round(parsed / HAPTIC_STEP);
    if (tick !== lastTick.current) void Haptics.selectionAsync().catch(() => undefined);
    lastTick.current = tick;
    selected.current = parsed;
    setDraft(parsed);
  };
  const touch = (x: number) => {
    if (width <= THUMB_SIZE) return;
    const position = Math.min(1, Math.max(0, (x - THUMB_SIZE / 2) / (width - THUMB_SIZE)));
    update(PROFILE_LAMBDA_SCHEMA.min + position * RANGE);
  };
  const finish = (commit: boolean) => {
    scale.value = withSpring(1, SPRING);
    onDraggingChange(false);
    if (commit) onCommit(selected.current);
    else { selected.current = value; setDraft(value); }
  };
  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => !disabled && width > THUMB_SIZE,
    onPanResponderGrant: event => {
      onDraggingChange(true);
      scale.value = withSpring((THUMB_SIZE + theme.spacing.xs) / THUMB_SIZE, SPRING);
      touch(event.nativeEvent.locationX);
    },
    onPanResponderMove: event => touch(event.nativeEvent.locationX),
    onPanResponderRelease: () => finish(true),
    onPanResponderTerminate: () => finish(false),
    onPanResponderTerminationRequest: () => false,
  });
  return { draft, width, setWidth, scale, update, panResponder };
}

export function ProfileDiversitySlider(props: SliderProps) {
  const { draft, width, setWidth, scale, update, panResponder } = useSliderGesture(props);
  const fraction = (draft - PROFILE_LAMBDA_SCHEMA.min) / RANGE;
  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const ticks = useMemo(() => Array.from({ length: TICK_COUNT + 1 }, (_, index) => index), []);

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>{ko.profile.diversityTitle}</Text>
        <Text style={styles.value}>{draft.toFixed(2)}</Text>
      </View>
      <Text style={styles.hint}>{ko.profile.diversityDescription}</Text>
      <View {...panResponder.panHandlers} accessible accessibilityRole="adjustable"
        accessibilityLabel={ko.profile.diversityTitle} accessibilityHint={ko.profile.diversityDescription}
        accessibilityState={{ disabled: props.disabled }}
        accessibilityValue={{ min: PROFILE_LAMBDA_SCHEMA.min, max: PROFILE_LAMBDA_SCHEMA.max,
          now: draft, text: draft.toFixed(2) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event => {
          if (props.disabled) return;
          const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
          const next = Math.min(PROFILE_LAMBDA_SCHEMA.max,
            Math.max(PROFILE_LAMBDA_SCHEMA.min, draft + direction * HAPTIC_STEP));
          update(next);
          props.onCommit(parseProfileLambda(next));
        }}
        onLayout={event => setWidth(event.nativeEvent.layout.width)}
        style={[styles.touchArea, props.disabled && styles.disabled]}>
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.fill, { width: `${fraction * 100}%` }]} />
          <View style={styles.ticks}>
            {ticks.map(index => <View key={index} style={styles.tick} />)}
          </View>
        </View>
        <Animated.View pointerEvents="none" style={[styles.thumb, thumbStyle,
          { left: fraction * Math.max(0, width - THUMB_SIZE) }]}>
          <View style={styles.thumbCenter} />
        </Animated.View>
      </View>
      <View style={styles.rangeLabels} accessible={false}>
        <Text style={styles.endpoint}>{PROFILE_LAMBDA_SCHEMA.min.toFixed(2)}</Text>
        <Text style={styles.endpoint}>{PROFILE_LAMBDA_SCHEMA.max.toFixed(2)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: theme.spacing.md },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md },
  title: { ...theme.typography.subtitle, color: theme.colors.text, flexShrink: 1 },
  value: { ...theme.typography.label, color: theme.colors.primary,
    backgroundColor: theme.colors.surface, borderRadius: theme.spacing.radius.control,
    paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs, fontVariant: ['tabular-nums'] },
  hint: { ...theme.typography.body, color: theme.colors.textSecondary },
  touchArea: { height: TOUCH_HEIGHT, justifyContent: 'center' },
  track: { height: theme.spacing.xs, marginHorizontal: THUMB_SIZE / 2,
    backgroundColor: theme.colors.border, borderRadius: theme.spacing.radius.circle },
  fill: { height: '100%', backgroundColor: theme.colors.primary, borderRadius: theme.spacing.radius.circle },
  ticks: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between' },
  tick: { width: theme.spacing.xxs, height: theme.spacing.sm, backgroundColor: theme.colors.textSecondary,
    borderRadius: theme.spacing.radius.circle },
  thumb: { ...theme.surface, position: 'absolute', height: THUMB_SIZE, width: THUMB_SIZE,
    borderRadius: theme.spacing.radius.circle, borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  thumbCenter: { width: theme.spacing.sm, height: theme.spacing.sm, borderRadius: theme.spacing.radius.circle,
    backgroundColor: theme.colors.primary },
  rangeLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: theme.spacing.sm },
  endpoint: { ...theme.typography.caption, color: theme.colors.textSecondary, fontVariant: ['tabular-nums'] },
  disabled: { opacity: 0.5 },
});
