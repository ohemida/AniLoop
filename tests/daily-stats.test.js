import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudService} from '../cloud/service.js';
import {dailyResult, summarizeDailyResults} from '../cloud/daily-stats.js';
import {percentileBelow} from '../assets/daily-stats.js';
import {CATEGORIES} from '../core.js';

function player(points, guesses) {
  const games = Object.fromEntries(
    CATEGORIES.map(({id, rounds}) => [
      id,
      {
        scores: Array(rounds).fill(id === 'screenshot' ? points : id === 'anidle' && guesses ? 5000 : 0),
        guesses: Array(guesses).fill({id: 'never expose this answer'}),
      },
    ]),
  );
  return dailyResult({games});
}

test('Daily results aggregate only scores and guesses, with a five-player minimum', () => {
  const results = [player(10000, 3), player(10000, 7), player(7500, 9), player(0, 20), player(0, 0)];
  assert.equal(summarizeDailyResults(results.slice(0, 4)), null);
  const stats = summarizeDailyResults(results);
  assert.deepEqual(stats.questions.screenshot[0], {players: 5, full: 40, any: 60, average: 5500});
  assert.deepEqual(stats.anidle, {solvePercent: 80, averageGuesses: 9.8, distribution: [1, 1, 1, 0, 1, 1]});
  assert.equal(percentileBelow(stats, 35000), 60);
  assert.doesNotMatch(JSON.stringify(stats), /answer/);
});

test('current-day Daily stats require completion, archive stats are public and cached', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const earlier = '2026-12-01';
  const rows = new Map([['daily:done', {day, scored: true}]]);
  let queries = 0;
  const repo = {
    getRuntime: async (key) => ({value: rows.get(key)}),
    dailyResults: async () => {
      queries++;
      return Array.from({length: 5}, () => player(10000, 3));
    },
    cacheRuntime: async (key, value) => rows.set(key, value),
  };
  const api = new CloudService(repo, {anime: []});
  const path = '/api/daily/stats?day=';
  await assert.rejects(api.handle(null, {}, 'GET', path + day, {}), /Finish today/);
  await assert.rejects(api.handle('still-playing', {}, 'GET', path + day, {}), /Finish today/);
  assert.ok((await api.handle('done', {}, 'GET', path + day, {})).stats);
  assert.ok((await api.handle(null, {}, 'GET', path + earlier, {})).stats);
  await api.handle(null, {}, 'GET', path + earlier, {});
  assert.equal(queries, 2);
});
