import packs from './themed-packs.json' with {type: 'json'};

export {packs};
export const HARDCORE = {id: 'hardcore', name: 'Hardcore', ranked: true};
export const challengeMode = (id) => id === HARDCORE.id ? HARDCORE : packs.find((pack) => pack.id === id);
const lower = (value) => String(value || '').toLowerCase();
const includes = (filter, values) => !filter?.length || filter.some((value) => values.includes(lower(value)));

export function themedEntries(entries, filters = {}) {
  return entries.filter((entry) => (
    (filters.yearMin === undefined || (Number.isFinite(entry.year) && entry.year >= filters.yearMin)) &&
    (filters.yearMax === undefined || (Number.isFinite(entry.year) && entry.year <= filters.yearMax)) &&
    includes(filters.genres, (entry.genres || []).map(lower)) &&
    includes(filters.tags, (entry.tags || []).map(lower)) &&
    includes(filters.studios, [lower(entry.studio)]) &&
    includes(filters.sources, [lower(entry.source)]) &&
    includes(filters.seasons, [lower(entry.season)])
  ));
}
