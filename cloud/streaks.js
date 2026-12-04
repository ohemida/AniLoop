import freezeItem from '../assets/streak-freeze.json' with {type: 'json'};

export const MAX_STREAK = 1_000_000_000;
export const dailyAdjustmentKey = (actor) => 'daily-streak-adjustment:' + actor;
export const dailyFreezeKey = (actor) => 'daily-streak-freeze:' + actor;
export const emptyFreeze = () => ({owned: 0, coveredDays: []});

export function previousDay(day) {
  return new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
}
const nextDay = (day) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

export function dailyStreak(days, day, adjustment = null, coveredDays = []) {
  const completed = new Set(days);
  const events = [...new Set([...days, ...coveredDays])].filter((date) => date <= day).sort();
  const completedToday = completed.has(day);
  const baseline = adjustment?.anchor <= day ? adjustment : null;
  let current = baseline?.current || 0;
  let best = baseline?.best || 0;
  let previous = baseline?.anchor || null;
  for (const date of events) {
    if (baseline && date <= baseline.anchor) continue;
    if (!completed.has(date)) {
      if (current && previous === previousDay(date)) previous = date;
      continue;
    }
    current = previous === previousDay(date) ? current + 1 : 1;
    best = Math.max(best, current);
    previous = date;
  }
  if (!previous || previous < previousDay(day)) current = 0;
  return {day, current, best, atRisk: current > 0 && !completedToday, completedToday};
}

// Freezes only protect days on or after the day they were bought, so a missed day can't be rescued afterwards,
// and each one expires `expiresAfterDays` after its purchase. `boughtOn` holds one purchase day per owned freeze.
// Records from before purchase days were stored count as bought on the release day.
const LEGACY_PURCHASE = '2026-12-04';
const addDays = (day, count) => new Date(Date.parse(day) + count * 86_400_000).toISOString().slice(0, 10);
export const freezeExpiry = (bought) => addDays(bought, freezeItem.expiresAfterDays);
/** A freeze bought on `bought` covers the days `bought` … expiry - 1. */
const freezeCovers = (bought, date) => bought <= date && date < freezeExpiry(bought);
export const freezePurchases = (freeze) =>
  [
    ...(freeze.boughtOn || []),
    ...Array(Math.max(0, freeze.owned - (freeze.boughtOn || []).length)).fill(LEGACY_PURCHASE),
  ]
    .sort()
    .slice(0, freeze.owned);
/** Purchase days of the freezes still usable on `day`. */
export const activeFreezes = (freeze, day) => freezePurchases(freeze).filter((bought) => freezeExpiry(bought) > day);
/** Purchase days worth keeping on `day`: active ones plus any that could still cover a recent missed day. */
export const keptFreezes = (freeze, day) =>
  freezePurchases(freeze).filter((bought) => freezeExpiry(bought) > addDays(day, -freezeItem.cap));

export function freezeGap(days, day, adjustment, freeze) {
  const none = {covered: [], boughtOn: activeFreezes(freeze, day)};
  if (!freeze.owned || adjustment?.anchor >= day) return none;
  const last = days
    .filter((date) => date < day)
    .sort()
    .at(-1);
  const anchor = adjustment?.anchor < day ? adjustment.anchor : null;
  const start = anchor && (!last || anchor > last) ? anchor : last;
  if (!start || !dailyStreak(days, start, adjustment, freeze.coveredDays).current) return none;
  const missing = (Date.parse(day) - Date.parse(start)) / 86_400_000 - 1;
  if (missing < 1 || missing > freezeItem.cap) return none;
  const daysToCover = [];
  for (let date = nextDay(start); date < day; date = nextDay(date)) {
    if (!freeze.coveredDays.includes(date)) daysToCover.push(date);
  }
  // Use the oldest freeze that was valid on each missed day (it may have expired since); if any day can't be
  // covered, the streak breaks and no freeze is spent.
  const left = freezePurchases(freeze);
  for (const date of daysToCover) {
    const index = left.findIndex((bought) => freezeCovers(bought, date));
    if (index < 0) return none;
    left.splice(index, 1);
  }
  return {covered: daysToCover, boughtOn: left.filter((bought) => freezeExpiry(bought) > day)};
}

export async function adjustedDailyStreak(repository, tx, actor, day, completeToday = false) {
  const key = dailyFreezeKey(actor);
  const [days, adjustment, saved] = await Promise.all([
    repository.dailyDates(actor, day),
    tx.get(dailyAdjustmentKey(actor)),
    tx.get(key),
  ]);
  if (completeToday) days.push(day);
  const freeze = saved || emptyFreeze();
  const {covered, boughtOn} = freezeGap(days, day, adjustment, freeze);
  const coveredDays = [...freeze.coveredDays, ...covered];
  const streak = dailyStreak(days, day, adjustment, coveredDays);
  const lastUse = covered.length ? {id: covered.at(-1), streak: streak.current} : freeze.lastUse;
  // Save when a freeze was used or one expired, so the stored count matches what the player sees.
  if (covered.length || boughtOn.length !== freeze.owned)
    await tx.put(key, {owned: boughtOn.length, boughtOn, coveredDays, ...(lastUse ? {lastUse} : {})}, actor);
  if (!saved) return streak;
  return {...streak, freeze: {owned: boughtOn.length, lastUse, expires: boughtOn.map(freezeExpiry)}};
}

export function infinityStreak(record) {
  const streak = record?.streakAdjustment || record;
  return {current: streak?.current || 0, best: streak?.best || 0};
}

export function recordInfinityAnswer(record, correct) {
  record.current = correct ? record.current + 1 : 0;
  record.best = Math.max(record.best, record.current);
  const adjustment = record.streakAdjustment;
  if (adjustment) {
    adjustment.current = correct ? adjustment.current + 1 : 0;
    adjustment.best = Math.max(adjustment.best, adjustment.current);
  }
}
