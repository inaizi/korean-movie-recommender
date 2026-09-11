// __tests__/database.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

// 仅替换平台桥，所有 SQL 由真正的 SQLite 引擎执行。
const Module = require('node:module');
const originalLoad = Module._load;
let sqlite = new DatabaseSync(':memory:');
let failWrites = false;
let failInitialization = false;
let opens = 0;
const adapter = {
  execAsync: async (sql: string) => {
    if (failInitialization) { failInitialization = false; throw new Error('disk unavailable'); }
    sqlite.exec(sql);
  },
  runAsync: async (sql: string, ...params: (number | string)[]) => {
    if (failWrites) throw new Error('disk full');
    return sqlite.prepare(sql).run(...params);
  },
  getAllAsync: async (sql: string, ...params: (number | string)[]) => sqlite.prepare(sql).all(...params),
  closeAsync: async () => undefined,
};
Module._load = function (id: string, ...args: unknown[]) {
  return id === 'expo-sqlite' ? { openDatabaseAsync: async () => { opens++; return adapter; } }
    : originalLoad.call(this, id, ...args);
};
const database: typeof import('../src/store/database') = require('../src/store/database');
const { useUserStore }: typeof import('../src/store/userStore') = require('../src/store/userStore');

function restartStore() {
  delete require.cache[require.resolve('../src/store/userStore')];
  return (require('../src/store/userStore') as typeof import('../src/store/userStore')).useUserStore;
}

test('SQLite initialization retries; CRUD transactions preserve state after restart', async () => {
  failInitialization = true;
  await assert.rejects(database.openDatabase(), /disk unavailable/);
  await Promise.all([database.openDatabase(), database.openDatabase()]);
  assert.equal(opens, 2);
  await useUserStore.getState().hydrate();
  await useUserStore.getState().hydrate();
  assert.equal(useUserStore.getState().hydrated, true);
  for (const id of [100, 1, 50]) {
    await useUserStore.getState().rate(id, 4);
    await useUserStore.getState().toggleWatchlist(id);
  }
  // 同一毫秒的操作也必须保留事件先后，防止重启顺序漂移。
  const before = useUserStore.getState();
  await useUserStore.getState().block(100);
  await useUserStore.getState().completeOnboarding();
  await database.setState('mmrLambda', '0.6');
  const restarted = restartStore();
  await restarted.getState().hydrate();
  assert.deepEqual([...restarted.getState().watchlist], [...before.watchlist]);
  assert.deepEqual([...restarted.getState().ratings], [...before.ratings]);
  assert.equal(restarted.getState().onboardingDone, true);
  assert.deepEqual([...restarted.getState().blocked], [100]);
  assert.equal(await database.getState('mmrLambda'), '0.6');
  assert.equal(await database.getState('missing'), null);
  await restarted.getState().rate(100, 5);
  assert.deepEqual([...restarted.getState().ratings.keys()], [1, 50, 100]);
  assert.equal(before.ratings.get(100), 4);
  await restarted.getState().unrate(1);
  await restarted.getState().toggleWatchlist(50);
  await database.setBlocked(100, false);
  assert.equal((await database.loadAll()).blocked.size, 0);
  await restarted.getState().loadDemoProfile(new Map([[50, 2], [1, 5]]));
  assert.deepEqual([...restarted.getState().ratings], [[50, 2], [1, 5]]);
  assert.deepEqual([...restarted.getState().watchlist], [100, 1]);
  await restarted.getState().reset();
  assert.equal((await database.loadAll()).ratings.size, 0);
  assert.equal(restarted.getState().onboardingDone, false);
  assert.equal(await database.getState('mmrLambda'), null);
});

test('invalid writes and transaction failure never publish partial state; queue recovers', async () => {
  const user = useUserStore.getState();
  await user.reset();
  for (const invalid of [NaN, Infinity, -1, 0, 2 ** 31, 1.5]) {
    await assert.rejects(user.rate(invalid, 5));
    await assert.rejects(database.deleteRating(invalid));
    await assert.rejects(database.toggleWatchlist(invalid));
    await assert.rejects(database.setBlocked(invalid));
  }
  for (const invalid of [NaN, Infinity, 0, 5.1]) await assert.rejects(user.rate(1, invalid));
  await assert.rejects(database.setBlocked(1, 'yes' as unknown as boolean));
  await assert.rejects(database.getState(' '));
  await assert.rejects(database.setState('x', 1 as unknown as string));
  await user.rate(1, 4);
  const snapshot = useUserStore.getState();
  failWrites = true;
  await assert.rejects(user.rate(1, 5), /disk full/);
  await assert.rejects(user.loadDemoProfile([{ movieId: 2, rating: 3 }]), /disk full/);
  failWrites = false;
  assert.equal(useUserStore.getState().ratings, snapshot.ratings);
  assert.equal((await database.loadAll()).ratings.get(1), 4);
  await Promise.all([user.rate(2, 3), user.rate(3, 5), user.toggleWatchlist(1), user.toggleWatchlist(1)]);
  assert.deepEqual([...useUserStore.getState().ratings], [[1, 4], [2, 3], [3, 5]]);
  assert.equal(useUserStore.getState().watchlist.size, 0);
  await user.loadDemoProfile([{ movieId: 2, rating: 1 }, { movieId: 2, rating: 5 }]);
  assert.equal(useUserStore.getState().ratings.get(2), 5);
});
