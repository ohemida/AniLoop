import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureRound,
  recordActivity,
  snapshotRound,
  collectStatistics,
  createStatistics,
  historySeries,
  seriesAverage,
} from '../assets/statistics.js';
import {CATEGORIES, ZOOM, dayKey} from '../core.js';
const makeRound = (mode = 'daily', day = '2026-11-16') => ({
  mode,
  seed: day + ':pack',
  number: mode === 'daily' ? day : 1,
  createdAt: day + 'T12:00:00Z',
  games: Object.fromEntries(CATEGORIES.map((c) => [c.id, {done: true, scores: [c.max], questions: []}])),
});
test('Active sessions, archive and snapshots count the same round once', () => {
  const round = makeRound(),
    state = {daily: round, history: []};
  recordActivity(state, round, new Date('2026-11-16T12:00:00'));
  captureRound(state, round, 'Test');
  state.history.push(snapshotRound(round, 'Test'));
  const result = collectStatistics(state, '2026-11-16');
  assert.equal(result.completed, 1);
  assert.equal(result.totalPoints, 100000);
  assert.equal(result.highestDaily.score, 100000);
  assert.equal(result.rounds[0].breakdown.opening, 15000);
});
test('Old total-only archives remain visible without invented category details', () => {
  const state = {
    history: [
      {
        key: 'daily:old',
        mode: 'daily',
        number: '2026-11-15',
        date: '2026-11-15T12:00:00Z',
        score: 68000,
        complete: true,
      },
    ],
  };
  const result = collectStatistics(state, '2026-11-16');
  assert.equal(result.highestDaily.score, 68000);
  assert.equal(result.rounds[0].breakdown, null);
  assert.equal(seriesAverage(result.rounds, 'opening'), null);
  assert.equal(seriesAverage(result.rounds, 'total'), 68000);
});
test('Play streak includes yesterday until today ends, and breaks after a missed day', () => {
  const state = {
    statistics: {version: 1, rounds: [], activityDays: ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-15']},
  };
  let result = collectStatistics(state, '2026-11-16');
  assert.equal(result.activeDays, 4);
  assert.equal(result.currentStreak, 1);
  assert.equal(result.bestStreak, 3);
  assert.equal(collectStatistics(state, '2026-11-17').currentStreak, 0);
});
test('Dates and ranges use calendar days; incomplete and future rounds do not enter chart', () => {
  const rounds = [
    {mode: 'daily', day: '2026-11-10', score: 100, complete: true},
    {mode: 'daily', day: '2026-11-16', score: 200, complete: false},
    {mode: 'daily', day: '2026-11-17', score: 300, complete: true},
  ];
  assert.equal(historySeries(rounds, {range: '7', today: '2026-11-16'}).length, 1);
  assert.equal(historySeries(rounds, {range: '1', today: '2026-11-16'}).length, 0);
});
test('Infinity picks one complete round and its matching breakdown per day', () => {
  const rounds = [
    {mode: 'infinity', day: '2026-11-16', score: 50000, complete: true, breakdown: {opening: 10000}},
    {mode: 'infinity', day: '2026-11-16', score: 70000, complete: true, breakdown: {opening: 5000}},
  ];
  const rows = historySeries(rounds, {mode: 'infinity', today: '2026-11-16'});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].score, 70000);
  assert.equal(seriesAverage(rows, 'opening'), 5000);
});
test('Zero-point completed rounds and category averages remain valid', () => {
  const rows = [
    {score: 0, breakdown: {opening: 0}},
    {score: 100, breakdown: null},
  ];
  assert.equal(seriesAverage(rows, 'opening'), 0);
  assert.equal(seriesAverage(rows, 'total'), 50);
  const state = {daily: makeRound()};
  for (const g of Object.values(state.daily.games)) g.scores = [0];
  assert.equal(collectStatistics(state, '2026-11-16').highestDaily.score, 0);
});
test('Daily graphs use quiz dates while activity follows the day actually played', () => {
  const round = makeRound('daily', '2026-11-15'),
    state = {};
  recordActivity(state, round, new Date('2026-11-16T12:00:00'));
  captureRound(state, round);
  const result = collectStatistics(state, '2026-11-16');
  assert.equal(result.rounds[0].day, '2026-11-15');
  assert.deepEqual(result.days, ['2026-11-16']);
});

test('Infinity history waits for Zoom and charts a completed 130,000 point round', () => {
  const today = dayKey();
  const round = makeRound('infinity', today);
  round.games.zoom = {done: false, scores: [], questions: []};
  assert.equal(snapshotRound(round).complete, false);

  round.games.zoom = {done: true, scores: [ZOOM.max], questions: []};
  const state = {infinity: round};
  captureRound(state, round);
  const rows = historySeries(collectStatistics(state).rounds, {mode: 'infinity', today});
  assert.equal(rows[0].score, 130000);
  assert.equal(rows[0].breakdown.zoom, 30000);

  const stats = createStatistics({
    state: () => state,
    session: () => round,
    dailyStreak: () => null,
    infinityBest: () => 0,
    achievementsView: () => '',
    esc: String,
    fmt: String,
    button: () => '',
    render: () => {},
  });
  const html = stats.view();
  assert.match(html, /130k<\/text>/);
  assert.match(html, /data-stats-series="zoom"/);
  assert.match(html, /6 of 6 categories complete/);
});

test('Statistics opens while the active round is loading and skips invalid saved history', () => {
  const day = dayKey();
  const legacy = makeRound('daily', day);
  const state = {
    history: [snapshotRound(legacy)],
    statistics: {version: 1, rounds: {old: null}, activityDays: {day}},
  };
  const stats = createStatistics({
    state: () => state,
    session: () => null,
    dailyStreak: () => null,
    infinityBest: () => 0,
    achievementsView: () => '',
    esc: String,
    fmt: String,
    button: () => '',
    render: () => {},
  });
  const html = stats.view();
  assert.match(html, /100k<\/text>/);
  assert.match(html, /1 recorded day/);
  assert.doesNotMatch(html, /stats-current-round/);
  recordActivity(state, legacy);
  captureRound(state, legacy);
  assert.equal(collectStatistics(state).completed, 1);
});
