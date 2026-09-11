// src/store/database.ts

import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { PersistedUserData, RatingInput } from '../data/types';

const DATABASE_NAME = 'movie-rec.db';
const MAX_MOVIE_ID = 2_147_483_647;
const MOVIE_ID_SCHEMA = { min: 1, max: MAX_MOVIE_ID, integer: true } as const;
const RATING_SCHEMA = { min: 0.5, max: 5, integer: false } as const;
const STATE_KEY_SCHEMA = { allowEmpty: false } as const;
const STATE_VALUE_SCHEMA = { allowEmpty: true } as const;

/** app_state 中的 온보딩 完成标记键。 */
export const ONBOARDING_STATE_KEY = 'onboardingDone';
/** app_state 中布尔完成标记的字符串值。 */
export const COMPLETED_STATE_VALUE = 'true';

const SCHEMA_SQL = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS ratings (
    movie_id INTEGER PRIMARY KEY, rating REAL NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS watchlist (
    movie_id INTEGER PRIMARY KEY, added_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blocked (
    movie_id INTEGER PRIMARY KEY, added_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY, value TEXT NOT NULL
  );
`;
const UPSERT_RATING_SQL = `
  INSERT INTO ratings (movie_id, rating, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(movie_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at
`;

interface NumberSchema {
  readonly min: number;
  readonly max: number;
  readonly integer: boolean;
}

interface MovieRow { readonly movie_id: number }
interface RatingRow extends MovieRow { readonly rating: number }
interface StateRow { readonly value: string }

let databasePromise: Promise<SQLiteDatabase> | undefined;
let lastWriteTime = 0;

/** 单调时间戳让同毫秒内的事件在重启后仍有确定顺序。 */
function nextWriteTime(): number {
  lastWriteTime = Math.max(Date.now(), lastWriteTime + 1);
  return lastWriteTime;
}

let pending: Promise<void> = Promise.resolve();

function parseNumber(value: unknown, schema: NumberSchema, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)
    || value < schema.min || value > schema.max
    || (schema.integer && !Number.isInteger(value))) {
    throw new TypeError(`${name}: expected ${schema.integer ? 'integer' : 'number'} in [${schema.min}, ${schema.max}]`);
  }
  return value;
}

function parseText(value: unknown, schema: { readonly allowEmpty: boolean }, name: string): string {
  if (typeof value !== 'string' || (!schema.allowEmpty && value.trim().length === 0)) {
    throw new TypeError(`${name}: expected ${schema.allowEmpty ? 'a string' : 'a non-empty string'}`);
  }
  return value;
}

function parseRating(input: RatingInput): RatingInput {
  return {
    movieId: parseNumber(input.movieId, MOVIE_ID_SCHEMA, 'movieId'),
    rating: parseNumber(input.rating, RATING_SCHEMA, 'rating'),
  };
}

async function initializeDatabase(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync(DATABASE_NAME);
  try {
    await db.execAsync(SCHEMA_SQL);
    return db;
  } catch (error) {
    try {
      await db.closeAsync();
    } catch (closeError) {
      throw new AggregateError([error, closeError], 'Database initialization and cleanup failed.');
    }
    throw error;
  }
}

function withDatabase<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  const result = pending.then(async () => operation(await openDatabase()));
  pending = result.then(() => undefined, () => undefined);
  return result;
}

async function transaction<T>(db: SQLiteDatabase, operation: () => Promise<T>): Promise<T> {
  await db.execAsync('BEGIN IMMEDIATE TRANSACTION');
  try {
    const result = await operation();
    await db.execAsync('COMMIT');
    return result;
  } catch (error) {
    try {
      await db.execAsync('ROLLBACK');
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Database transaction and rollback failed.');
    }
    throw error;
  }
}

/**
 * 打开共享数据库并创建表；初始化失败后允许重试。
 * @returns 已初始化的 SQLiteDatabase；无参数；时间/额外空间 O(1)，不计磁盘等待。
 */
export async function openDatabase(): Promise<SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = initializeDatabase().catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

/**
 * 在同一事务中读取用户快照。
 * @returns 新建的评分 Map、片单/屏蔽 Set 和完成标记；无参数；时间/空间 O(R + W + B)。
 */
export async function loadAll(): Promise<PersistedUserData> {
  return withDatabase(db => transaction(db, async () => {
    const ratings = await db.getAllAsync<RatingRow>('SELECT movie_id, rating FROM ratings ORDER BY updated_at ASC, movie_id ASC');
    const watchlist = await db.getAllAsync<MovieRow>('SELECT movie_id FROM watchlist ORDER BY added_at ASC, movie_id ASC');
    const blocked = await db.getAllAsync<MovieRow>('SELECT movie_id FROM blocked');
    const state = await db.getAllAsync<StateRow>(
      'SELECT value FROM app_state WHERE key = ?', ONBOARDING_STATE_KEY,
    );
    return {
      ratings: new Map(ratings.map(row => {
        const input = parseRating({ movieId: row.movie_id, rating: row.rating });
        return [input.movieId, input.rating] as const;
      })),
      watchlist: new Set(watchlist.map(row => parseNumber(row.movie_id, MOVIE_ID_SCHEMA, 'watchlist.movie_id'))),
      blocked: new Set(blocked.map(row => parseNumber(row.movie_id, MOVIE_ID_SCHEMA, 'blocked.movie_id'))),
      onboardingDone: state[0]?.value === COMPLETED_STATE_VALUE,
    };
  }));
}

/**
 * @param movieId 正整数电影 ID。
 * @param rating [0.5, 5] 内的有限评分。
 * @returns 写入完成的 Promise；时间 O(log R)，额外空间 O(1)。
 */
export async function upsertRating(movieId: number, rating: number): Promise<void> {
  const input = parseRating({ movieId, rating });
  await withDatabase(async db => {
    await db.runAsync(UPSERT_RATING_SQL, input.movieId, input.rating, nextWriteTime());
  });
}

/**
 * @param movieId 待删除评分的电影 ID；不存在时无操作。
 * @returns 删除完成的 Promise；时间 O(log R)，额外空间 O(1)。
 */
export async function deleteRating(movieId: number): Promise<void> {
  const id = parseNumber(movieId, MOVIE_ID_SCHEMA, 'movieId');
  await withDatabase(async db => { await db.runAsync('DELETE FROM ratings WHERE movie_id = ?', id); });
}

/**
 * 原子切换片单成员状态。
 * @param movieId 正整数电影 ID。
 * @returns 提交后是否在片单中；时间 O(log W)，额外空间 O(1)。
 */
export async function toggleWatchlist(movieId: number): Promise<boolean> {
  const id = parseNumber(movieId, MOVIE_ID_SCHEMA, 'movieId');
  return withDatabase(db => transaction(db, async () => {
    const removed = await db.runAsync('DELETE FROM watchlist WHERE movie_id = ?', id);
    if (removed.changes > 0) return false;
    await db.runAsync('INSERT INTO watchlist (movie_id, added_at) VALUES (?, ?)', id, nextWriteTime());
    return true;
  }));
}

/**
 * @param movieId 正整数电影 ID。
 * @param blocked 是否屏蔽该电影，默认为 true。
 * @returns 写入完成的 Promise；时间 O(log B)，额外空间 O(1)。
 */
export async function setBlocked(movieId: number, blocked: boolean = true): Promise<void> {
  const id = parseNumber(movieId, MOVIE_ID_SCHEMA, 'movieId');
  if (typeof blocked !== 'boolean') throw new TypeError('blocked: expected a boolean');
  await withDatabase(async db => {
    if (blocked) {
      await db.runAsync(
        'INSERT INTO blocked (movie_id, added_at) VALUES (?, ?) ON CONFLICT(movie_id) DO NOTHING',
        id, nextWriteTime(),
      );
    } else {
      await db.runAsync('DELETE FROM blocked WHERE movie_id = ?', id);
    }
  });
}

/**
 * @param key 非空状态键。
 * @returns 字符串值，不存在时为 null；时间 O(log S + L)，空间 O(L)，L 为字符串长度。
 */
export async function getState(key: string): Promise<string | null> {
  const stateKey = parseText(key, STATE_KEY_SCHEMA, 'key');
  return withDatabase(async db => {
    const rows = await db.getAllAsync<StateRow>('SELECT value FROM app_state WHERE key = ?', stateKey);
    return rows[0]?.value ?? null;
  });
}

/**
 * @param key 非空状态键。
 * @param value 状态字符串；结构化数据由调用方序列化。
 * @returns 写入完成的 Promise；时间 O(log S + L)，空间 O(L)，L 为字符串长度。
 */
export async function setState(key: string, value: string): Promise<void> {
  const stateKey = parseText(key, STATE_KEY_SCHEMA, 'key');
  const stateValue = parseText(value, STATE_VALUE_SCHEMA, 'value');
  await withDatabase(async db => {
    await db.runAsync(
      'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      stateKey, stateValue,
    );
  });
}

/**
 * 在一个事务中替换全部评分；其他用户数据保持原值。
 * @param ratings 评分对象序列；重复 movieId 采用最后一项。
 * @returns 提交完成的 Promise；时间 O(R + N log N)，额外空间 O(N)，N 为输入条数。
 */
export async function replaceRatings(ratings: readonly RatingInput[]): Promise<void> {
  const inputs = ratings.map(parseRating);
  await withDatabase(db => transaction(db, async () => {
    await db.runAsync('DELETE FROM ratings');
    for (const input of inputs) {
      await db.runAsync(UPSERT_RATING_SQL, input.movieId, input.rating, nextWriteTime());
    }
  }));
}

/**
 * 在一个事务中清空四张用户表。
 * @returns 提交完成的 Promise；无参数；时间 O(R + W + B + S)，额外空间 O(1)。
 */
export async function resetAll(): Promise<void> {
  await withDatabase(db => transaction(db, async () => {
    await db.runAsync('DELETE FROM ratings');
    await db.runAsync('DELETE FROM watchlist');
    await db.runAsync('DELETE FROM blocked');
    await db.runAsync('DELETE FROM app_state');
  }));
}
