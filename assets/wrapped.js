// AniLoop Wrapped: a yearly recap released every 1 December.
// The AniLoop year runs from 1 December of the previous year to 30 November.
import {CATEGORIES} from '../core.js';

export const FIRST_WRAPPED_YEAR = 2027;
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function wrappedPeriod(year) {
  return {from: `${year - 1}-12-01`, to: `${year}-11-30`};
}

/** The newest released Wrapped (stays available until the next one), or null before the first release. */
export function releasedWrappedYear(now = new Date()) {
  const year = now.getUTCMonth() === 11 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return year >= FIRST_WRAPPED_YEAR ? year : null;
}

/** The AniLoop year that is still running (for admin previews). */
export function runningWrappedYear(now = new Date()) {
  return now.getUTCMonth() === 11 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

/** December is Wrapped season: the release is announced on the overview. */
export const wrappedSeason = (now = new Date()) => now.getUTCMonth() === 11 && releasedWrappedYear(now) !== null;

/**
 * rows: [{mode: 'daily' | 'infinity', score, breakdown: {category: points}, day: 'YYYY-MM-DD'}]
 * extras: {duel: {quick|bullet|long: {rating, played, wins}}, dailyBest, infinityBest, achievements}
 */
export function summarizeWrapped(year, rows, extras = {}) {
  const {from, to} = wrappedPeriod(year);
  const played = rows.filter(
    (r) => ['daily', 'infinity'].includes(r.mode) && Number.isFinite(r.score) && r.day >= from && r.day <= to,
  );
  const days = [...new Set(played.map((r) => r.day))].sort();
  let longestRun = 0;
  let run = 0;
  let previous = null;
  for (const day of days) {
    run = previous && Date.parse(day) - Date.parse(previous) === 86_400_000 ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
    previous = day;
  }
  const months = new Map();
  for (const r of played) months.set(r.day.slice(0, 7), (months.get(r.day.slice(0, 7)) || 0) + 1);
  const busiest = [...months].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || null;
  const categories = CATEGORIES.map((c) => {
    const scored = played.filter((r) => Number.isFinite(r.breakdown?.[c.id]));
    const points = scored.reduce((sum, r) => sum + r.breakdown[c.id], 0);
    return {
      id: c.id,
      name: c.name,
      rounds: scored.length,
      points,
      rate: scored.length ? points / (scored.length * c.max) : null,
    };
  });
  const rated = categories.filter((c) => c.rate !== null && c.rounds >= 3).sort((a, b) => b.rate - a.rate);
  const best = played.reduce((top, r) => (!top || r.score > top.score ? r : top), null);
  const duel = Object.entries(extras.duel || {})
    .filter(([, r]) => r?.played)
    .sort((a, b) => b[1].played - a[1].played);
  return {
    year,
    from,
    to,
    rounds: played.length,
    dailies: played.filter((r) => r.mode === 'daily').length,
    infinity: played.filter((r) => r.mode === 'infinity').length,
    points: played.reduce((sum, r) => sum + r.score, 0),
    activeDays: days.length,
    longestRun,
    // Dailies with Zoom are worth 130,000; everything else 100,000.
    perfect: played.filter((r) => r.score === (r.breakdown?.zoom === undefined ? 100000 : 130000)).length,
    best,
    busiestMonth: busiest ? {name: MONTHS[Number(busiest[0].slice(5, 7)) - 1], rounds: busiest[1]} : null,
    categories,
    strongest: rated[0] || null,
    weakest: rated.length > 1 ? rated.at(-1) : null,
    duel: duel.length
      ? {
          time: duel[0][0],
          ...duel[0][1],
          played: duel.reduce((n, [, r]) => n + r.played, 0),
          wins: duel.reduce((n, [, r]) => n + (r.wins || 0), 0),
        }
      : null,
    dailyBest: extras.dailyBest || 0,
    infinityBest: extras.infinityBest || 0,
    achievements: extras.achievements || 0,
  };
}
