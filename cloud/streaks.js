export const MAX_STREAK = 1_000_000_000;
export const dailyAdjustmentKey = (actor) => 'daily-streak-adjustment:' + actor;

export function previousDay(day) {
  return new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
}

export function dailyStreak(days, day, adjustment = null) {
  const completed = [...new Set(days)].filter((date) => date <= day).sort();
  const completedToday = completed.at(-1) === day;
  const baseline = adjustment?.anchor <= day ? adjustment : null;
  let current = baseline?.current || 0;
  let best = baseline?.best || 0;
  let previous = baseline?.anchor || null;
  for (const date of completed) {
    if (baseline && date <= baseline.anchor) continue;
    current = previous === previousDay(date) ? current + 1 : 1;
    best = Math.max(best, current);
    previous = date;
  }
  if (!previous || previous < previousDay(day)) current = 0;
  return {day, current, best, atRisk: current > 0 && !completedToday, completedToday};
}

export async function adjustedDailyStreak(repository, actor, day) {
  const row = await repository.getRuntime(dailyAdjustmentKey(actor));
  return repository.dailyStreak(actor, day, row?.value);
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
