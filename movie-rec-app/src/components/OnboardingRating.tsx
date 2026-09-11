// src/components/OnboardingRating.tsx

import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Star, X } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { theme } from '../theme';
import { OnboardingAction } from './OnboardingFeedback';

const STAR_VALUES = [1, 2, 3, 4, 5] as const;

interface OnboardingRatingProps {
  readonly title: string;
  readonly onConfirm: (score: number) => void;
  readonly onCancel: () => void;
}

interface OnboardingStarProps {
  readonly value: number;
  readonly selected: number;
  readonly onSelect: (value: number) => void;
}

function OnboardingStar({ value, selected, onSelect }: OnboardingStarProps) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={animatedStyle}>
      <Pressable accessibilityRole="radio" accessibilityLabel={ko.onboarding.progress(value, STAR_VALUES.length)}
        accessibilityState={{ checked: value === selected }} onPress={() => onSelect(value)}
        onPressIn={() => { scale.value = withSpring(0.95, theme.motion.spring.star); }}
        onPressOut={() => { scale.value = withSpring(1, theme.motion.spring.star); }} style={styles.star}>
        <Star size={theme.spacing.icon.large} strokeWidth={theme.spacing.icon.stroke}
          color={theme.colors.primary} fill={value <= selected ? theme.colors.accent : theme.colors.transparent} />
      </Pressable>
    </Animated.View>
  );
}

function OnboardingRatingContent({ title, onConfirm, onCancel }: OnboardingRatingProps) {
  const [score, setScore] = useState(0);
  return (
    <View style={styles.sheet}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.watched}>{ko.onboarding.watched}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={ko.common.close}
          onPress={onCancel} style={styles.close}>
          <X color={theme.colors.primary} size={theme.spacing.icon.normal}
            strokeWidth={theme.spacing.icon.stroke} />
        </Pressable>
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{ko.detail.ratingPrompt}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={ko.detail.ratingPrompt} style={styles.stars}>
        {STAR_VALUES.map(value => <OnboardingStar key={value} value={value} selected={score} onSelect={setScore} />)}
      </View>
      <Text style={styles.hint}>{ko.detail.ratingHint}</Text>
      <OnboardingAction label={ko.common.confirm} disabled={score === 0} onPress={() => onConfirm(score)} />
      <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
        <Text style={styles.cancelLabel}>{ko.common.cancel}</Text>
      </Pressable>
    </View>
  );
}

export function OnboardingRating(props: OnboardingRatingProps) {
  return (
    <Modal transparent visible onRequestClose={props.onCancel} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.overlay}>
        <SafeAreaView style={styles.safeArea}>
          <ScrollView contentContainerStyle={styles.modalContent} bounces={false}>
            <View accessibilityViewIsModal importantForAccessibility="yes">
              <OnboardingRatingContent {...props} />
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.overlay.favorite,
  },
  safeArea: { flex: theme.spacing.layout.flex },
  modalContent: {
    flexGrow: theme.spacing.layout.flex,
    justifyContent: 'flex-end',
    padding: theme.spacing.lg,
  },
  sheet: {
    ...theme.surface,
    padding: theme.spacing.xl,
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignSelf: 'center',
    gap: theme.spacing.lg,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.lg,
  },
  watched: {
    ...theme.typography.label,
    color: theme.colors.primary,
  },
  close: {
    width: theme.spacing.xxxl,
    height: theme.spacing.xxxl,
    borderRadius: theme.spacing.radius.circle,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.background,
  },
  title: {
    ...theme.typography.title,
    color: theme.colors.text,
  },
  description: {
    ...theme.typography.body,
    color: theme.colors.textSecondary,
  },
  hint: {
    ...theme.typography.caption,
    color: theme.colors.textSecondary,
  },
  stars: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: theme.spacing.xs,
    rowGap: theme.spacing.sm,
  },
  star: {
    width: theme.spacing.xxxl,
    height: theme.spacing.xxxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancel: {
    minHeight: theme.spacing.xxxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelLabel: { ...theme.typography.label, color: theme.colors.textSecondary },
});
