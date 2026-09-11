// src/theme/motion.ts

export const motion = {
  duration: {
    instant: 0,
    fast: 120,
    normal: 240,
    slow: 400,
  },
  spring: {
    cardPress: {
      damping: 24,
      stiffness: 340,
      mass: 0.8,
    },
    flyOut: {
      damping: 22,
      stiffness: 180,
      mass: 1,
    },
    star: {
      damping: 10,
      stiffness: 260,
      mass: 0.65,
    },
  },
} as const;

export type Motion = typeof motion;
