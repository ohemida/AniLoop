import packs from './themed-packs.json' with {type: 'json'};

export {packs};
export const HARDCORE = {id: 'hardcore', name: 'Hardcore', ranked: true};
export const challengeMode = (id) => (id === HARDCORE.id ? HARDCORE : packs.find((pack) => pack.id === id));
const lower = (value) => String(value || '').toLowerCase();
const includes = (filter, values) => !filter?.length || filter.some((value) => values.includes(lower(value)));

export function themedEntries(entries, filters = {}) {
  return entries.filter((entry) => !packRejectReason(entry, filters));
}

export function packRejectReason(entry, filters) {
  if (
    (filters.yearMin !== undefined && (!Number.isFinite(entry.year) || entry.year < filters.yearMin)) ||
    (filters.yearMax !== undefined && (!Number.isFinite(entry.year) || entry.year > filters.yearMax))
  )
    return 'year';
  if (!includes(filters.genres, (entry.genres || []).map(lower))) return 'genres';
  if (!includes(filters.tags, (entry.tags || []).map(lower))) return 'tags';
  if (!includes(filters.studios, [lower(entry.studio)])) return 'studios';
  if (!includes(filters.sources, [lower(entry.source)])) return 'sources';
  if (!includes(filters.seasons, [lower(entry.season)])) return 'seasons';
  // Seasonal packs (scripts/seasonal_pack.mjs) list their pool entries explicitly.
  if (filters.ids?.length && !filters.ids.includes(entry.id)) return 'ids';
  return null;
}
