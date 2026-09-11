// src/store/userStore.ts

import { create, type StoreApi } from 'zustand';
import type { DemoRatings, RatingInput } from '../data/types';
import * as database from './database';

/** 用户状态；Map 和 Set 在每次内容变化时替换为新实例。 */
export interface UserState {
  readonly ratings: ReadonlyMap<number, number>;
  readonly watchlist: ReadonlySet<number>;
  readonly blocked: ReadonlySet<number>;
  readonly onboardingDone: boolean;
  readonly hydrated: boolean;
  /** 评分、片单、屏蔽或初始化快照变化时递增。 */
  readonly profileVersion: number;
}

/** 异步动作；SQLite 失败时拒绝 Promise，内存状态保持原值。 */
export interface UserActions {
  /** @returns 恢复完成的 Promise；无参数；时间/空间 O(R + W + B)，已恢复时 O(1)。 */
  readonly hydrate: () => Promise<void>;
  /** @param movieId 电影 ID。@param rating [0.5, 5] 评分。@returns 完成的 Promise；时间/空间 O(R)。 */
  readonly rate: (movieId: number, rating: number) => Promise<void>;
  /** @param movieId 电影 ID。@returns 删除完成的 Promise；时间/空间 O(R)。 */
  readonly unrate: (movieId: number) => Promise<void>;
  /** @param movieId 电影 ID。@returns 切换完成的 Promise；时间/空间 O(W)。 */
  readonly toggleWatchlist: (movieId: number) => Promise<void>;
  /** @param movieId 电影 ID。@returns 屏蔽完成的 Promise；时间/空间 O(B)。 */
  readonly block: (movieId: number) => Promise<void>;
  /** @returns 온보딩 标记写入完成的 Promise；无参数；时间 O(log S)，空间 O(1)。 */
  readonly completeOnboarding: () => Promise<void>;
  /** @param ratings 替换评分，其他状态保持原值。@returns 完成的 Promise；时间 O(R + N log N)，空间 O(N)。 */
  readonly loadDemoProfile: (ratings: DemoRatings) => Promise<void>;
  /** @returns 清空用户数据的 Promise；无参数；时间 O(R + W + B + S)，额外空间 O(1)。 */
  readonly reset: () => Promise<void>;
}

/** R/W/B/S 分别为评分、片单、屏蔽、应用状态的数量。 */
export type UserStore = UserState & UserActions;

type SetUser = StoreApi<UserStore>['setState'];
type GetUser = StoreApi<UserStore>['getState'];
type Enqueue = (operation: () => Promise<void>) => Promise<void>;

function initialState(): UserState {
  return {
    ratings: new Map<number, number>(),
    watchlist: new Set<number>(),
    blocked: new Set<number>(),
    onboardingDone: false,
    hydrated: false,
    profileVersion: 0,
  };
}

function createQueue(): Enqueue {
  let pending = Promise.resolve();
  return operation => {
    const result = pending.then(operation);
    pending = result.then(() => undefined, () => undefined);
    return result;
  };
}

function copyDemoRatings(ratings: DemoRatings): readonly RatingInput[] {
  const entries: Iterable<RatingInput | readonly [number, number]> = ratings;
  return Array.from(entries, entry => 'movieId' in entry
    ? { movieId: entry.movieId, rating: entry.rating }
    : { movieId: entry[0], rating: entry[1] });
}

function ratingActions(set: SetUser, enqueue: Enqueue): Pick<UserActions, 'rate' | 'unrate' | 'loadDemoProfile'> {
  return {
    rate: (movieId, rating) => enqueue(async () => {
      await database.upsertRating(movieId, rating);
      set(state => ({
        ratings: new Map([...state.ratings].filter(([id]) => id !== movieId).concat([[movieId, rating]])),
        profileVersion: state.profileVersion + 1,
      }));
    }),
    unrate: movieId => enqueue(async () => {
      await database.deleteRating(movieId);
      set(state => ({
        ratings: new Map([...state.ratings].filter(([id]) => id !== movieId)),
        profileVersion: state.profileVersion + 1,
      }));
    }),
    loadDemoProfile: async ratings => {
      const inputs = copyDemoRatings(ratings);
      await enqueue(async () => {
        await database.replaceRatings(inputs);
        set(state => ({
          ratings: new Map(inputs.map(input => [input.movieId, input.rating])),
          profileVersion: state.profileVersion + 1,
        }));
      });
    },
  };
}

function collectionActions(set: SetUser, enqueue: Enqueue): Pick<UserActions, 'toggleWatchlist' | 'block'> {
  return {
    toggleWatchlist: movieId => enqueue(async () => {
      const included = await database.toggleWatchlist(movieId);
      set(state => ({
        watchlist: new Set(included
          ? [...state.watchlist, movieId]
          : [...state.watchlist].filter(id => id !== movieId)),
        profileVersion: state.profileVersion + 1,
      }));
    }),
    block: movieId => enqueue(async () => {
      await database.setBlocked(movieId, true);
      set(state => ({
        blocked: new Set([...state.blocked, movieId]),
        profileVersion: state.profileVersion + 1,
      }));
    }),
  };
}

function lifecycleActions(set: SetUser, get: GetUser, enqueue: Enqueue):
Pick<UserActions, 'hydrate' | 'completeOnboarding' | 'reset'> {
  return {
    hydrate: () => enqueue(async () => {
      if (get().hydrated) return;
      const loaded = await database.loadAll();
      set(state => ({
        ratings: new Map(loaded.ratings),
        watchlist: new Set(loaded.watchlist),
        blocked: new Set(loaded.blocked),
        onboardingDone: loaded.onboardingDone,
        hydrated: true,
        profileVersion: state.profileVersion + 1,
      }));
    }),
    completeOnboarding: () => enqueue(async () => {
      await database.setState(database.ONBOARDING_STATE_KEY, database.COMPLETED_STATE_VALUE);
      set({ onboardingDone: true });
    }),
    reset: () => enqueue(async () => {
      await database.resetAll();
      set(state => ({
        ...initialState(),
        hydrated: true,
        profileVersion: state.profileVersion + 1,
      }));
    }),
  };
}

/**
 * Zustand 用户 store；动作按调用顺序提交 SQLite 并发布新状态。
 * @param selector 可选的状态选择器。
 * @returns 选中的用户状态；时间为选择器的复杂度，默认读取 O(1)。
 * getState() 供组件外读取；异步动作的复杂度见 UserActions。
 */
export const useUserStore = create<UserStore>()((set, get) => {
  const enqueue = createQueue();
  return {
    ...initialState(),
    ...ratingActions(set, enqueue),
    ...collectionActions(set, enqueue),
    ...lifecycleActions(set, get, enqueue),
  };
});
