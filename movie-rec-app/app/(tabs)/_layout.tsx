// app/(tabs)/_layout.tsx

import { useRef, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurTargetView, BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { Heart, Home, Search, User } from 'lucide-react-native';

import { ko } from '../../src/i18n';
import { theme } from '../../src/theme';

const tabRoutes = [
  { name: 'index', title: ko.tabs.home, Icon: Home },
  { name: 'search', title: ko.tabs.search, Icon: Search },
  { name: 'watchlist', title: ko.tabs.watchlist, Icon: Heart },
  { name: 'profile', title: ko.tabs.profile, Icon: User },
] as const;

type BlurTarget = RefObject<View | null>;

function useTabBlurTargets(): Readonly<Record<string, BlurTarget>> {
  return {
    index: useRef<View>(null),
    search: useRef<View>(null),
    watchlist: useRef<View>(null),
    profile: useRef<View>(null),
  };
}

export function TabBarBackground({ target }: { readonly target: BlurTarget }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <BlurView
        blurTarget={target}
        blurMethod="dimezisBlurViewSdk31Plus"
        tint="systemUltraThinMaterialLight"
        intensity={theme.spacing.tabBar.blurIntensity}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.tabBarTint} />
    </View>
  );
}

function renderTabScreens() {
  return tabRoutes.map(({ name, title, Icon }) => (
    <Tabs.Screen
      key={name}
      name={name}
      options={{
        title,
        tabBarAccessibilityLabel: title,
        tabBarIcon: ({ color, focused }) => (
          <Icon
            color={color}
            size={theme.spacing.icon.normal}
            strokeWidth={focused
              ? theme.spacing.icon.activeStroke
              : theme.spacing.icon.stroke}
          />
        ),
      }}
    />
  ));
}

export function TabsLayout() {
  const insets = useSafeAreaInsets();
  const blurTargets = useTabBlurTargets();
  const bottomPadding = Math.max(insets.bottom, theme.spacing.tabBar.paddingBottom);

  return (
    <Tabs
      initialRouteName="index"
      screenLayout={({ children, route }) => (
        <BlurTargetView ref={blurTargets[route.name]} style={styles.scene}>
          {children}
        </BlurTargetView>
      )}
      screenOptions={({ route }) => ({
        headerShown: false,
        animation: 'none',
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarLabelStyle: styles.tabBarLabel,
        tabBarStyle: [
          styles.tabBar,
          {
            height: theme.spacing.tabBar.contentHeight + bottomPadding,
            paddingBottom: bottomPadding,
          },
        ],
        tabBarBackground: () => (
          <TabBarBackground target={blurTargets[route.name]} />
        ),
        sceneStyle: styles.scene,
      })}
    >
      {renderTabScreens()}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  scene: {
    flex: theme.spacing.layout.flex,
    backgroundColor: theme.colors.background,
  },
  tabBar: {
    position: 'absolute',
    backgroundColor: theme.colors.transparent,
    borderTopColor: theme.colors.border,
    borderTopWidth: theme.spacing.border.divider,
    paddingTop: theme.spacing.tabBar.paddingTop,
    elevation: theme.spacing.tabBar.elevation,
    boxShadow: 'none',
  },
  tabBarTint: {
    ...StyleSheet.absoluteFill,
    backgroundColor: theme.colors.overlay.tabBar,
  },
  tabBarLabel: {
    ...theme.typography.label,
    marginTop: theme.spacing.tabBar.labelGap,
  },
});

export default TabsLayout;
