// src/theme/typography.ts

import type { TextStyle } from 'react-native';

const family = {
  regular: 'Pretendard-Regular',
  semibold: 'Pretendard-SemiBold',
  bold: 'Pretendard-Bold',
} as const;

const weight = {
  regular: '400',
  semibold: '600',
  bold: '700',
} as const;

// 三种字重全部随应用离线打包，缺失资源直接在构建时报告。
export const FONT_ASSETS = {
  [family.regular]: require('../../assets/fonts/Pretendard-Regular.otf'),
  [family.semibold]: require('../../assets/fonts/Pretendard-SemiBold.otf'),
  [family.bold]: require('../../assets/fonts/Pretendard-Bold.otf'),
} as const;

type FontWeight = keyof typeof family;

function fontStyle(fontWeight: FontWeight): TextStyle {
  return { fontFamily: family[fontWeight] };
}

// 传统排印阶梯：12、14、16、20、24、32。
const scale = {
  display: 32,
  title: 24,
  subtitle: 20,
  body: 16,
  caption: 12,
  label: 14,
} as const;

export const typography = {
  family,
  weight,
  scale,
  display: {
    ...fontStyle('bold'),
    fontSize: scale.display,
    lineHeight: 42,
    letterSpacing: -0.6,
  },
  title: {
    ...fontStyle('bold'),
    fontSize: scale.title,
    lineHeight: 34,
    letterSpacing: -0.35,
  },
  subtitle: {
    ...fontStyle('semibold'),
    fontSize: scale.subtitle,
    lineHeight: 28,
    letterSpacing: -0.2,
  },
  body: {
    ...fontStyle('regular'),
    fontSize: scale.body,
    lineHeight: 26,
    letterSpacing: 0,
  },
  caption: {
    ...fontStyle('regular'),
    fontSize: scale.caption,
    lineHeight: 18,
    letterSpacing: 0,
  },
  label: {
    ...fontStyle('semibold'),
    fontSize: scale.label,
    lineHeight: 20,
    letterSpacing: 0,
  },
} as const;

export type Typography = typeof typography;
