// src/components/OnboardingDeck.tsx

import { useCallback, useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector, type ScrollView } from 'react-native-gesture-handler';
import { ArrowUp, Heart, X } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  interpolate, Extrapolation, runOnJS, runOnUI, useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';

import type { Movie } from '../data/types';
import { ko } from '../i18n/ko';
import { theme } from '../theme';
import { OnboardingCard } from './OnboardingCard';
import { OnboardingRating } from './OnboardingRating';

export type OnboardingDecision = 'like' | 'dislike' | 'watched' | 'skip';
const SWIPE_THRESHOLD = 0.25;
const MAX_ROTATION = 12;
const STACK_SCALES = [1, 0.95, 0.90] as const;
const SCORES = { like: 4.5, dislike: 2.0, skip: null } as const;

interface OnboardingDeckProps {
  readonly movies: readonly Movie[];
  readonly onRecord: (movieId: number, score: number | null) => Promise<boolean>;
  readonly scrollRef: RefObject<ScrollView | null>;
}

export function onboardingSwipeDecision(x: number, y: number, width: number): OnboardingDecision | null {
  'worklet';
  const threshold = width * SWIPE_THRESHOLD;
  if (y < -threshold && Math.abs(y) > Math.abs(x)) return 'watched';
  if (Math.abs(x) > threshold && Math.abs(x) >= Math.abs(y)) return x > 0 ? 'like' : 'dislike';
  return null;
}

function impact() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

function useCardMotion(width: number, height: number, onSettled: (score: number | null) => void) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const locked = useSharedValue(false);
  const home = () => {
    'worklet';
    x.value = withSpring(0, theme.motion.spring.cardPress);
    y.value = withSpring(0, theme.motion.spring.cardPress);
  };
  const fly = (score: number | null, direction: OnboardingDecision) => {
    'worklet';
    const done = (finished: boolean | undefined) => {
      if (finished) runOnJS(onSettled)(score);
    };
    if (direction === 'like' || direction === 'dislike') {
      y.value = withSpring(0, theme.motion.spring.flyOut);
      x.value = withSpring((direction === 'like' ? 1 : -1) * (width + height), theme.motion.spring.flyOut, done);
    } else {
      x.value = withSpring(0, theme.motion.spring.flyOut);
      y.value = withSpring((direction === 'watched' ? -1 : 1) * (height + width), theme.motion.spring.flyOut, done);
    }
  };
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, {
      rotate: `${interpolate(x.value, [-width / 2, 0, width / 2],
        [-MAX_ROTATION, 0, MAX_ROTATION], Extrapolation.CLAMP)}deg`,
    }],
  }));
  const likeStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value,
    [0, width * SWIPE_THRESHOLD], [0, 1], Extrapolation.CLAMP) }));
  const dislikeStyle = useAnimatedStyle(() => ({ opacity: interpolate(-x.value,
    [0, width * SWIPE_THRESHOLD], [0, 1], Extrapolation.CLAMP) }));
  return { x, y, locked, home, fly, cardStyle, likeStyle, dislikeStyle };
}

type CardMotion = ReturnType<typeof useCardMotion>;

function useDecisionGesture(card: CardMotion, width: number, scrollRef: OnboardingDeckProps['scrollRef'],
  announce: (choice: OnboardingDecision) => void) {
  const { locked, x, y, home, fly } = card;
  const decide = (choice: OnboardingDecision) => {
    'worklet';
    if (locked.value) return;
    locked.value = true;
    runOnJS(announce)(choice);
    if (choice === 'watched') home();
    else fly(SCORES[choice], choice);
  };
  const pan = Gesture.Pan().minDistance(theme.spacing.sm).maxPointers(1).blocksExternalGesture(scrollRef)
    .onUpdate(event => {
      if (locked.value) return;
      x.value = event.translationX;
      y.value = event.translationY;
    })
    .onEnd((event, success) => {
      if (!success) return;
      const choice = onboardingSwipeDecision(event.translationX, event.translationY, width);
      if (choice) decide(choice);
    })
    .onFinalize(() => {
      if (!locked.value) home();
    });
  return { pan, choose: (choice: OnboardingDecision) => runOnUI(decide)(choice) };
}

function useDeckController({ movies, onRecord, scrollRef }: OnboardingDeckProps, width: number, height: number) {
  const [phase, setPhase] = useState<'idle' | 'rating' | 'saving'>('idle');
  const ratingSubmitted = useRef(false);
  const settle = async (score: number | null) => {
    try {
      if (await onRecord(movies[0].id, score)) return;
    } catch {
      // 保存失败后的卡片恢复。
    }
    ratingSubmitted.current = false;
    runOnUI(() => { home(); locked.value = false; })();
    setPhase('idle');
  };
  const card = useCardMotion(width, height, settle);
  const { home, locked } = card;
  const announce = useCallback((choice: OnboardingDecision) => {
    impact();
    setPhase(choice === 'watched' ? 'rating' : 'saving');
  }, []);
  const gesture = useDecisionGesture(card, width, scrollRef, announce);
  const confirm = (score: number) => {
    if (phase !== 'rating' || ratingSubmitted.current || !Number.isInteger(score) || score < 1 || score > 5) return;
    ratingSubmitted.current = true;
    setPhase('saving');
    impact();
    runOnUI(card.fly)(score, 'watched');
  };
  const cancel = () => {
    if (ratingSubmitted.current) return;
    runOnUI(() => { home(); locked.value = false; })();
    setPhase('idle');
  };
  return { ...gesture, ...card, phase, confirm, cancel };
}

interface OnboardingControlsProps {
  readonly disabled: boolean;
  readonly choose: (choice: OnboardingDecision) => void;
}

function OnboardingControls({ disabled, choose }: OnboardingControlsProps) {
  return (
    <View style={styles.controls}>
      <View style={styles.buttonRow}>
        <View style={styles.labeledButton}>
          <Pressable accessibilityRole="button" accessibilityLabel={ko.onboarding.dislike}
            accessibilityState={{ disabled }} disabled={disabled} onPress={() => choose('dislike')}
            style={[styles.circle, styles.dislikeButton]}>
            <X color={theme.colors.primary} size={theme.spacing.icon.large} strokeWidth={theme.spacing.icon.stroke} />
          </Pressable>
          <Text style={styles.buttonLabel}>{ko.onboarding.dislike}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityHint={ko.onboarding.skipHint}
          accessibilityState={{ disabled }} disabled={disabled} onPress={() => choose('skip')} style={styles.skip}>
          <Text style={styles.skipLabel}>{ko.onboarding.skip}</Text>
        </Pressable>
        <View style={styles.labeledButton}>
          <Pressable accessibilityRole="button" accessibilityLabel={ko.onboarding.like}
            accessibilityState={{ disabled }} disabled={disabled} onPress={() => choose('like')}
            style={[styles.circle, styles.likeButton]}>
            <Heart color={theme.colors.primary} size={theme.spacing.icon.large} strokeWidth={theme.spacing.icon.stroke} />
          </Pressable>
          <Text style={styles.buttonLabel}>{ko.onboarding.like}</Text>
        </View>
      </View>
    </View>
  );
}

function OnboardingStack({ movies, width, controller }: {
  readonly movies: readonly Movie[];
  readonly width: number;
  readonly controller: ReturnType<typeof useDeckController>;
}) {
  return (
    <View style={styles.stage}>
      <View style={{ width }}>
        {[...movies].reverse().map((movie, reversedIndex) => {
          const depth = movies.length - reversedIndex - 1;
          if (depth === 0) return null;
          return <View key={movie.id} pointerEvents="none" accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.backCard, { transform: [{ translateY: depth * theme.spacing.poster.gap },
              { scale: STACK_SCALES[depth] }], transformOrigin: 'bottom' }]}>
            <OnboardingCard movie={movie} />
          </View>;
        })}
        <GestureDetector gesture={controller.pan}>
          <Animated.View style={controller.cardStyle}>
            <OnboardingCard movie={movies[0]} likeStyle={controller.likeStyle} dislikeStyle={controller.dislikeStyle} />
          </Animated.View>
        </GestureDetector>
      </View>
    </View>
  );
}

export function OnboardingDeck(props: OnboardingDeckProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const controller = useDeckController(props, width, height);
  const availableHeight = height - insets.top - insets.bottom - theme.spacing.xxxl * 9;
  const posterWidth = Math.max(theme.spacing.xxxl * 3, availableHeight * theme.spacing.poster.aspectRatio);
  const cardWidth = Math.min(width - theme.spacing.layout.screenHorizontal * 2,
    theme.spacing.layout.contentMaxWidth / 2, posterWidth);
  return (
    <View style={styles.deck}>
      <OnboardingStack movies={props.movies} width={cardWidth} controller={controller} />
      <Pressable accessibilityRole="button" accessibilityLabel={ko.onboarding.watched}
        accessibilityHint={ko.onboarding.watchedHint} disabled={controller.phase !== 'idle'}
        accessibilityState={{ disabled: controller.phase !== 'idle' }}
        onPress={() => controller.choose('watched')} style={styles.watched}>
        <ArrowUp color={theme.colors.primary} size={theme.spacing.icon.small} strokeWidth={theme.spacing.icon.stroke} />
        <Text style={styles.hint}>{ko.onboarding.watchedHint}</Text>
      </Pressable>
      <OnboardingControls disabled={controller.phase !== 'idle'} choose={controller.choose} />
      {controller.phase === 'rating' && <OnboardingRating title={props.movies[0].title}
        onConfirm={controller.confirm} onCancel={controller.cancel} />}
    </View>
  );
}

const styles = StyleSheet.create({
  deck: { flex: theme.spacing.layout.flex, gap: theme.spacing.sm },
  stage: {
    flexGrow: theme.spacing.layout.flex,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: theme.spacing.xs,
    paddingBottom: theme.spacing.poster.gap * 2,
  },
  backCard: {
    ...theme.poster.card,
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  watched: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.spacing.xxxl,
    paddingHorizontal: theme.spacing.sm,
  },
  hint: { ...theme.typography.caption, color: theme.colors.textSecondary, flexShrink: theme.spacing.layout.flex },
  controls: { alignItems: 'center', gap: theme.spacing.sm },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.lg,
  },
  labeledButton: { alignItems: 'center', gap: theme.spacing.sm },
  circle: {
    width: theme.spacing.xxxl + theme.spacing.xl,
    height: theme.spacing.xxxl + theme.spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.spacing.radius.circle,
  },
  dislikeButton: {
    backgroundColor: theme.colors.overlay.favorite,
    borderWidth: theme.spacing.border.divider,
    borderColor: theme.colors.primary,
  },
  likeButton: { backgroundColor: theme.colors.accent },
  buttonLabel: { ...theme.typography.label, color: theme.colors.primary },
  skip: {
    minHeight: theme.spacing.xxxl,
    paddingHorizontal: theme.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipLabel: { ...theme.typography.label, color: theme.colors.textSecondary },
});
