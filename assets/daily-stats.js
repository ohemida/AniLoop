export function percentileBelow(stats, score) {
  const below = stats.scores.reduce((count, [points, players]) => count + (points < score ? players : 0), 0);
  return Math.round((100 * below) / stats.players);
}

export function createDailyStats(api, onChange) {
  const days = new Map();
  return function statsFor(day) {
    let record = days.get(day);
    if (record && (record.pending || Date.now() - record.at < (record.stats ? 300_000 : 30_000))) return record.stats;
    record = {pending: true, stats: record?.stats || null};
    days.set(day, record);
    api('/api/daily/stats?' + new URLSearchParams({day}))
      .then(({stats}) => {
        record.stats = stats;
      })
      .catch(() => {})
      .finally(() => {
        record.pending = false;
        record.at = Date.now();
        if (record.stats) onChange(day);
      });
    return record.stats;
  };
}
