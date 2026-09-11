// src/components/OnboardingFeedback.tsx

import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { ArrowRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { ko } from '../i18n/ko';
import { useUserStore } from '../store/userStore';
import { theme } from '../theme';
import { StateIllustration } from './StateIllustration';

interface OnboardingActionProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
}

export function OnboardingAction({ label, onPress, disabled, busy }: OnboardingActionProps) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={animatedStyle}>
      <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ disabled, busy }} disabled={disabled} onPress={onPress}
        onPressIn={() => { scale.value = withSpring(0.95, theme.motion.spring.cardPress); }}
        onPressOut={() => { scale.value = withSpring(1, theme.motion.spring.cardPress); }}
        style={[styles.action, disabled && !busy && styles.disabledAction]}>
        <Text style={styles.actionLabel}>{label}</Text>
        {busy ? <ActivityIndicator color={theme.colors.surface} /> :
          <ArrowRight size={theme.spacing.icon.normal} color={theme.colors.surface}
            strokeWidth={theme.spacing.icon.stroke} />}
      </Pressable>
    </Animated.View>
  );
}

export function OnboardingCompletion({ onComplete }: { readonly onComplete: () => void }) {
  const completeOnboarding = useUserStore(state => state.completeOnboarding);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(false);
  const finish = async () => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(false);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    try {
      await completeOnboarding();
      onComplete();
    } catch {
      pending.current = false;
      setSaving(false);
      setError(true);
    }
  };
  return (
    <View style={styles.completion}>
      <View style={styles.message}>
        <Image source={require('../../assets/images/onboarding_done.png')}
          contentFit="contain" style={styles.illustration} accessible={false} />
        <Text accessibilityRole="header" style={styles.title}>{ko.onboarding.completionTitle}</Text>
        <Text style={styles.subtitle}>{ko.onboarding.completionSubtitle}</Text>
      </View>
      {error && <Text accessibilityRole="alert" style={styles.error}>{ko.common.dataError}</Text>}
      <OnboardingAction label={ko.onboarding.completionAction} onPress={() => { void finish(); }}
        disabled={saving} busy={saving} />
    </View>
  );
}

export function OnboardingError({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <View style={styles.errorContent}>
      <StateIllustration kind="error" />
      <Text accessibilityRole="alert" style={styles.subtitle}>
        {ko.common.dataError}
      </Text>
      <OnboardingAction
        label={ko.common.retry}
        onPress={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  completion: {
    flex: theme.spacing.layout.flex,
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignSelf: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xxl,
  },
  message: {
    alignItems: 'center',
    gap: theme.spacing.lg,
  },
  illustration: {
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth / 2,
    aspectRatio: 1,
  },
  title: {
    ...theme.typography.display,
    color: theme.colors.text,
    textAlign: 'center',
  },
  subtitle: {
    ...theme.typography.body,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  action: {
    minHeight: theme.spacing.xxxl + theme.spacing.sm,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.spacing.radius.control,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
  },
  disabledAction: {
    backgroundColor: theme.colors.textSecondary,
  },
  actionLabel: {
    ...theme.typography.body,
    color: theme.colors.surface,
  },
  error: {
    ...theme.typography.label,
    color: theme.colors.primary,
    textAlign: 'center',
  },
  errorContent: {
    flex: theme.spacing.layout.flex,
    alignSelf: 'center',
    width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xl,
  },
});
