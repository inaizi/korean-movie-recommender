// src/components/AppStartup.tsx

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ko } from '../i18n/ko';
import { useUserStore } from '../store/userStore';
import { theme } from '../theme';

/** Routes remain unmounted until the persisted onboarding flag has been restored. */
export function useAppStartup() {
  const hydrated = useUserStore(state => state.hydrated);
  const hydrate = useUserStore(state => state.hydrate);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt(current => current + 1);
  }, []);

  useEffect(() => {
    if (hydrated) return;
    let active = true;
    void hydrate().catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [attempt, hydrate, hydrated]);

  return { hydrated, failed: !hydrated && failed, retry };
}

export function AppStartupFeedback({ failed, onRetry }: {
  readonly failed: boolean;
  readonly onRetry: () => void;
}) {
  return (
    <View style={styles.content}>
      {!failed && <ActivityIndicator color={theme.colors.primary} />}
      <Text accessibilityRole={failed ? 'alert' : undefined} style={styles.message}>
        {failed ? ko.common.dataError : ko.common.loading}
      </Text>
      {failed && (
        <Pressable accessibilityRole="button" accessibilityLabel={ko.common.retry}
          onPress={onRetry} style={styles.retry}>
          <Text style={styles.label}>{ko.common.retry}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: theme.spacing.layout.flex, alignSelf: 'center', width: '100%',
    maxWidth: theme.spacing.layout.contentMaxWidth,
    justifyContent: 'center', alignItems: 'center', gap: theme.spacing.lg,
    padding: theme.spacing.layout.screenHorizontal,
  },
  message: { ...theme.typography.body, color: theme.colors.textSecondary, textAlign: 'center' },
  retry: {
    minHeight: theme.spacing.xxxl, paddingHorizontal: theme.spacing.xl,
    justifyContent: 'center', backgroundColor: theme.colors.primary,
    borderRadius: theme.spacing.radius.control,
  },
  label: { ...theme.typography.label, color: theme.colors.surface },
});
