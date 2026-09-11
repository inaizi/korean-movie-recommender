// src/components/ProfileDemoProfiles.ts

import type { RatingInput } from '../data/types';

export const PROFILE_DEMO_RATINGS = {
  thriller: [
    { movieId: 4226, rating: 5 },
    { movieId: 50, rating: 5 },
    { movieId: 904, rating: 5 },
    { movieId: 27773, rating: 5 },
    { movieId: 112556, rating: 5 },
    { movieId: 5266, rating: 4.5 },
    { movieId: 1343, rating: 4.5 },
    { movieId: 152077, rating: 5 },
    { movieId: 161634, rating: 4.5 },
    { movieId: 4963, rating: 4.5 },
    { movieId: 474, rating: 4.5 },
    { movieId: 2353, rating: 4.5 },
    { movieId: 832, rating: 4.5 },
    { movieId: 1333, rating: 5 },
    { movieId: 91658, rating: 5 },
    { movieId: 97304, rating: 4.5 },
    { movieId: 103688, rating: 4.5 },
    { movieId: 143385, rating: 4.5 },
    { movieId: 162082, rating: 5 },
    { movieId: 32, rating: 5 },
  ],
  romance: [
    { movieId: 912, rating: 5 },
    { movieId: 2671, rating: 5 },
    { movieId: 2424, rating: 5 },
    { movieId: 7293, rating: 4.5 },
    { movieId: 902, rating: 5 },
    { movieId: 39183, rating: 5 },
    { movieId: 4014, rating: 4.5 },
    { movieId: 915, rating: 5 },
    { movieId: 905, rating: 5 },
    { movieId: 951, rating: 4.5 },
    { movieId: 955, rating: 4.5 },
    { movieId: 111921, rating: 5 },
    { movieId: 56949, rating: 4.5 },
    { movieId: 168326, rating: 5 },
    { movieId: 192385, rating: 5 },
    { movieId: 105355, rating: 5 },
    { movieId: 6942, rating: 5 },
    { movieId: 4246, rating: 4.5 },
    { movieId: 7361, rating: 5 },
    { movieId: 1704, rating: 4.5 },
  ],
  newUser: [],
} as const satisfies Readonly<Record<string, readonly RatingInput[]>>;

export type ProfileDemoId = keyof typeof PROFILE_DEMO_RATINGS;
