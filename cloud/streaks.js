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

export function freezeGap(days, day, adjustment, freeze) {
  if (!freeze.owned || adjustment?.anchor >= day) return [];
  const last = days
    .filter((date) => date < day)
    .sort()
    .at(-1);
  const anchor = adjustment?.anchor < day ? adjustment.anchor : null;
  const start = anchor && (!last || anchor > last) ? anchor : last;
  if (!start || !dailyStreak(days, start, adjustment, freeze.coveredDays).current) return [];
  const missing = (Date.parse(day) - Date.parse(start)) / 86_400_000 - 1;
  if (missing < 1 || missing > freezeItem.cap) return [];
  const daysToCover = [];
  for (let date = nextDay(start); date < day; date = nextDay(date)) {
    if (!freeze.coveredDays.includes(date)) daysToCover.push(date);
  }
  return daysToCover.length <= freeze.owned ? daysToCover : [];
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
  const covered = freezeGap(days, day, adjustment, freeze);
  const coveredDays = [...freeze.coveredDays, ...covered];
  const streak = dailyStreak(days, day, adjustment, coveredDays);
  if (covered.length) {
    const lastUse = {id: covered.at(-1), streak: streak.current};
    await tx.put(key, {owned: freeze.owned - covered.length, coveredDays, lastUse}, actor);
    return {...streak, freeze: {owned: freeze.owned - covered.length, lastUse}};
  }
  return saved ? {...streak, freeze: {owned: freeze.owned, lastUse: freeze.lastUse}} : streak;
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
