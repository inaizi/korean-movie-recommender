// src/components/StateIllustration.tsx

import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { theme } from '../theme';

const SOURCES = {
  watchlist: require('../../assets/images/empty_watchlist.jpg'),
  ratings: require('../../assets/images/empty_ratings.jpg'),
  search: require('../../assets/images/empty_search.jpg'),
  error: require('../../assets/images/error_state.jpg'),
} as const;

export function StateIllustration({ kind }: { readonly kind: keyof typeof SOURCES }) {
  return (
    <View style={styles.frame} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={SOURCES[kind]} contentFit="contain" style={styles.image} accessible={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    maxWidth: theme.spacing.xxxl * 4,
    aspectRatio: 1,
    alignSelf: 'center',
    borderRadius: theme.spacing.radius.surface,
    overflow: 'hidden',
  },
  image: { ...StyleSheet.absoluteFill },
});
