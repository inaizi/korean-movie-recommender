// src/theme/spacing.ts

export const spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
  layout: {
    flex: 1,
    screenHorizontal: 24,
    screenTop: 32,
    sectionGap: 32,
    textGap: 12,
    contentMaxWidth: 640,
  },
  poster: {
    gap: 14,
    carouselInset: 24,
    aspectRatio: 2 / 3,
    favoriteInset: 8,
    favoriteSize: 40,
  },
  radius: {
    poster: 12,
    surface: 20,
    control: 10,
    circle: 999,
  },
  border: {
    divider: 1,
  },
  icon: {
    small: 18,
    normal: 24,
    large: 28,
    stroke: 1.75,
    activeStroke: 2.25,
  },
  tabBar: {
    contentHeight: 64,
    paddingTop: 8,
    paddingBottom: 8,
    labelGap: 4,
    blurIntensity: 24,
    elevation: 0,
  },
  shadow: {
    poster: {
      offsetX: 0,
      offsetY: 8,
      blur: 24,
      spread: 0,
    },
    favorite: {
      offsetX: 0,
      offsetY: 1,
      blur: 4,
      spread: 0,
    },
    surface: {
      offsetX: 0,
      offsetY: 3,
      blur: 12,
      spread: 0,
    },
  },
} as const;

export type Spacing = typeof spacing;
