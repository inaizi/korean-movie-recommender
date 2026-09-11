// src/theme/colors.ts

export const colors = {
  background: '#FAF7F2',
  surface: '#FFFFFF',
  primary: '#14524A',
  accent: '#E9B44C',
  text: '#1C1A17',
  textSecondary: '#7C776E',
  border: '#E9E3D8',
  shadow: 'rgba(28,26,23,0.10)',
  transparent: 'transparent',
  overlay: {
    favorite: 'rgba(255,255,255,0.88)',
    tabBar: 'rgba(255,255,255,0.80)',
  },
} as const;

export type Colors = typeof colors;
