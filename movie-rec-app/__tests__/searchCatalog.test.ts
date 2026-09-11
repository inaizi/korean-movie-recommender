// __tests__/searchCatalog.test.ts
/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCatalog } from '../src/data/catalog';
import { loadSubject, loadThemeFixture } from './moduleFixture';

const search = loadSubject<typeof import('../src/components/SearchCatalog')>(
  'src/components/SearchCatalog.tsx', {
    '../store/userStore': {}, '../theme': loadThemeFixture(),
  },
);

test('search text: Korean syllables, decomposed Hangul, initials, and English match actual catalog', async () => {
  const catalog = await loadCatalog();
  const index = search.buildSearchIndex(catalog);
  const movie = catalog.movies.find(item => item.title === '토이 스토리 4');
  assert.ok(movie);
  assert.equal(search.extractInitials(movie.title), 'ㅌㅇ ㅅㅌㄹ 4');
  for (const query of ['토이 스토리 4', '토이 스토리 4'.normalize('NFD'), 'ㅌㅇㅅㅌㄹ4', '  ToY  Story 4 ']) {
    assert.ok(search.searchMovies(index, query, []).some(item => item.id === movie.id), query);
  }
  assert.equal(search.searchMovies(index, 'zzznomatch2026', []).length, 0);
});

test('search filters: multiple genres form a union and clearing restores the whole catalog', async () => {
  const catalog = await loadCatalog();
  const index = search.buildSearchIndex(catalog);
  const filtered = search.searchMovies(index, '', ['액션', '로맨스']);
  assert.ok(filtered.length > 0 && filtered.length < catalog.movies.length);
  assert.ok(filtered.every(movie => movie.genres.includes('액션') || movie.genres.includes('로맨스')));
  assert.equal(search.searchMovies(index, '', []).length, 800);
});

test('search sorts: rating, release year, and personalized ranks preserve the shared catalog', async () => {
  const catalog = await loadCatalog();
  const ids = catalog.movies.map(movie => movie.id);
  const byRating = search.sortSearchMovies(catalog.movies, 'rating', new Map());
  const byYear = search.sortSearchMovies(catalog.movies, 'recent', new Map());
  assert.ok(byRating.every((movie, index) => index === 0 || byRating[index - 1].rating >= movie.rating));
  assert.ok(byYear.every((movie, index) => index === 0 || (byYear[index - 1].year ?? 0) >= (movie.year ?? 0)));
  const rank = new Map([[ids[600], 0], [ids[550], 1]]);
  const personalized = search.sortSearchMovies(catalog.movies, 'recommended', rank);
  assert.deepEqual(personalized.slice(0, 2).map(movie => movie.id), [ids[600], ids[550]]);
  assert.deepEqual(catalog.movies.map(movie => movie.id), ids);
});
