import test from 'node:test';
import assert from 'node:assert/strict';
import {
  releasedWrappedYear,
  runningWrappedYear,
  summarizeWrapped,
  wrappedPeriod,
  wrappedSeason,
} from '../assets/wrapped.js';

test('Wrapped is released every 1 December, starting in 2027', () => {
  assert.equal(releasedWrappedYear(new Date('2026-12-04T10:00:00Z')), null);
  assert.equal(releasedWrappedYear(new Date('2027-11-30T23:00:00Z')), null);
  assert.equal(releasedWrappedYear(new Date('2027-12-01T00:00:00Z')), 2027);
  assert.equal(releasedWrappedYear(new Date('2028-06-01T00:00:00Z')), 2027);
  assert.equal(wrappedSeason(new Date('2027-12-10T00:00:00Z')), true);
  assert.equal(wrappedSeason(new Date('2028-01-10T00:00:00Z')), false);
  assert.equal(runningWrappedYear(new Date('2026-12-04T00:00:00Z')), 2027);
  assert.deepEqual(wrappedPeriod(2027), {from: '2026-12-01', to: '2027-11-30'});
});

test('Wrapped summarizes only the AniLoop year', () => {
  const full = {screenshot: 30000, character: 30000, opening: 15000, ending: 15000, anidle: 10000};
  const half = {screenshot: 15000, character: 0, opening: 7500, ending: 7500, anidle: 5000};
  const rows = [
    {mode: 'daily', score: 100000, breakdown: full, day: '2026-12-01'},
    {mode: 'daily', score: 35000, breakdown: half, day: '2026-12-02'},
    {mode: 'infinity', score: 35000, breakdown: half, day: '2026-12-03'},
    {mode: 'infinity', score: 50000, breakdown: half, day: '2027-03-10'},
    {mode: 'daily', score: 90000, breakdown: full, day: '2027-12-01'}, // next AniLoop year
    {mode: 'duel', score: 10, breakdown: {}, day: '2027-01-01'},
  ];
  const w = summarizeWrapped(2027, rows, {
    duel: {quick: {rating: 1016, played: 3, wins: 2}, bullet: null},
    achievements: 4,
  });
  assert.equal(w.rounds, 4);
  assert.equal(w.dailies, 2);
  assert.equal(w.points, 220000);
  assert.equal(w.activeDays, 4);
  assert.equal(w.longestRun, 3);
  assert.equal(w.perfect, 1);
  assert.equal(w.best.day, '2026-12-01');
  assert.equal(w.busiestMonth.name, 'December');
  assert.equal(w.strongest.id, 'screenshot');
  assert.equal(w.weakest.id, 'character');
  assert.deepEqual([w.duel.time, w.duel.played, w.duel.wins], ['quick', 3, 2]);
  assert.equal(w.achievements, 4);
});

test('Wrapped keeps the perfect score specific to each Infinity round format', () => {
  const rows = [
    {mode: 'infinity', score: 100000, breakdown: {screenshot: 30000}, day: '2026-12-03'},
    {mode: 'infinity', score: 130000, breakdown: {screenshot: 30000, zoom: 30000}, day: '2026-12-05'},
    {mode: 'infinity', score: 100000, breakdown: {screenshot: 30000, zoom: 0}, day: '2026-12-06'},
  ];
  assert.equal(summarizeWrapped(2027, rows).perfect, 2);
});
