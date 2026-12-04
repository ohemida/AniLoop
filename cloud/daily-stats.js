import {LOOP_CATEGORIES, sessionCategories} from '../core.js';

export const dailyResultPrefix = (day) => 'daily-result:' + day + ':';
export const MIN_DAILY_PLAYERS = 5;
const guessBuckets = [3, 8, 13, 18, 22];
const percent = (count, total) => Math.round((100 * count) / total);

export function dailyResult(session) {
  const scores = Object.fromEntries(sessionCategories(session).map(({id}) => [id, [...session.games[id].scores]]));
  const anidle = session.games.anidle;
  return {scores, anidleGuesses: anidle.guesses.length};
}

export function summarizeDailyResults(results) {
  const players = results.length;
  if (players < MIN_DAILY_PLAYERS) return null;
  const questions = {};
  // Only categories every stored result has (a Daily either has Zoom for everyone or for nobody).
  const categories = LOOP_CATEGORIES.filter(({id}) => results.every((result) => result.scores[id]));
  for (const {id, rounds, max} of categories) {
    questions[id] = Array.from({length: rounds}, (_, index) => {
      const points = results.map((result) => result.scores[id][index]);
      return {
        players,
        full: percent(points.filter((score) => score === max / rounds).length, players),
        any: percent(points.filter((score) => score > 0).length, players),
        average: Math.round(points.reduce((sum, score) => sum + score, 0) / players),
      };
    });
  }
  const scores = new Map(),
    distribution = [0, 0, 0, 0, 0, 0];
  let solved = 0,
    guesses = 0;
  for (const result of results) {
    const total = categories.reduce((sum, {id}) => sum + result.scores[id].reduce((a, b) => a + b, 0), 0);
    scores.set(total, (scores.get(total) || 0) + 1);
    if (result.scores.anidle[0] > 0) {
      solved++;
      guesses += result.anidleGuesses;
      distribution[guessBuckets.findIndex((limit) => result.anidleGuesses <= limit)]++;
    } else distribution[5]++;
  }
  return {
    players,
    questions,
    anidle: {
      solvePercent: percent(solved, players),
      averageGuesses: solved ? Math.round((10 * guesses) / solved) / 10 : null,
      distribution,
    },
    scores: [...scores.entries()].sort(([a], [b]) => a - b),
  };
}
