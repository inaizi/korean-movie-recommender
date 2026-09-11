// src/theme/index.ts

import { colors } from './colors';
import { motion } from './motion';
import { spacing } from './spacing';
import { typography } from './typography';

export { colors } from './colors';
export { motion } from './motion';
export { spacing } from './spacing';
export { FONT_ASSETS, typography } from './typography';
export type { Colors } from './colors';
export type { Motion } from './motion';
export type { Spacing } from './spacing';
export type { Typography } from './typography';

type ShadowMetrics = {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly blur: number;
  readonly spread: number;
};

function boxShadow(metrics: ShadowMetrics): string {
  return `${metrics.offsetX}px ${metrics.offsetY}px ${metrics.blur}px ${metrics.spread}px ${colors.shadow}`;
}

// 海报阴影容器与图片裁切区域。
const poster = {
  card: {
    borderRadius: spacing.radius.poster,
    backgroundColor: colors.surface,
    boxShadow: boxShadow(spacing.shadow.poster),
  },
  image: {
    borderRadius: spacing.radius.poster,
    aspectRatio: spacing.poster.aspectRatio,
    overflow: 'hidden',
  },
  carousel: {
    gap: spacing.poster.gap,
    paddingHorizontal: spacing.poster.carouselInset,
  },
  favorite: {
    position: 'absolute',
    top: spacing.poster.favoriteInset,
    right: spacing.poster.favoriteInset,
    width: spacing.poster.favoriteSize,
    height: spacing.poster.favoriteSize,
    borderRadius: spacing.radius.circle,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlay.favorite,
    boxShadow: boxShadow(spacing.shadow.favorite),
  },
} as const;

export const theme = {
  colors,
  typography,
  spacing,
  motion,
  poster,
  surface: {
    borderRadius: spacing.radius.surface,
    backgroundColor: colors.surface,
    boxShadow: boxShadow(spacing.shadow.surface),
  },
} as const;

export type Theme = typeof theme;
