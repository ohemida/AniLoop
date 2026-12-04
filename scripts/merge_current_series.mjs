import {readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {mergeMembers, seriesKeys} from './series_pool.mjs';

const root = new URL('../', import.meta.url);
const json = async (file) => JSON.parse(await readFile(new URL(file, root), 'utf8'));

export function mergeCurrentSeries(pool, media, oldSeries, overrides) {
  const existing = pool.anime.map((entry) => ({
    ...entry,
    anilistIds: oldSeries[entry.id] || entry.anilistIds || [entry.anilistId],
  }));
  const keys = seriesKeys(
    media,
    overrides,
    existing.map((entry) => entry.anilistIds),
  );
  const groups = new Map();
  for (const entry of existing) {
    const key = keys.get(entry.anilistId) || entry.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const idsByGroup = new Map();
  for (const [id, key] of keys) {
    if (!groups.has(key)) continue;
    if (!idsByGroup.has(key)) idsByGroup.set(key, []);
    idsByGroup.get(key).push(id);
  }
  const aliases = {...pool.redirects};
  const legacy = {...pool.legacy};
  const newSeries = {};
  const anime = [];
  for (const [key, members] of groups) {
    members.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
    const primary = members[0];
    const main = members.length > 1 ? mergeMembers(members, true) : primary;
    const ids = [...new Set([...(main.anilistIds || []), ...(idsByGroup.get(key) || [])])].sort((a, b) => a - b);
    if (ids.length > 1) newSeries[main.id] = ids;
    for (const id of ids) if ('al-' + id !== main.id) aliases['al-' + id] = main.id;
    for (const member of members.slice(1)) legacy[member.id] = member;
    delete aliases[main.id];
    delete legacy[main.id];
    if (ids.length > 1) main.anilistIds = ids;
    else delete main.anilistIds;
    anime.push(main);
  }
  for (const alias of Object.keys(aliases)) {
    while (aliases[aliases[alias]]) aliases[alias] = aliases[aliases[alias]];
  }
  return {pool: {...pool, anime, redirects: aliases, legacy}, series: newSeries};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [pool, cache, oldSeries, overrides] = await Promise.all([
    json('data/pool.json'),
    json('.runtime/pool-build/anilist.json'),
    json('data/anilist-series.json'),
    json('data/series-overrides.json'),
  ]);
  const result = mergeCurrentSeries(pool, cache.media, oldSeries, overrides);
  console.log(pool.anime.length + ' → ' + result.pool.anime.length + ' anime');
  for (const [id, old] of Object.entries(result.pool.legacy))
    if (!pool.legacy?.[id]) console.log(id + ' ' + old.title + ' → ' + result.pool.redirects[id]);
  const preview = process.argv.indexOf('--preview');
  if (preview >= 0) await writeFile(process.argv[preview + 1], JSON.stringify(result.pool));
  if (process.argv.includes('--write')) {
    await writeFile(new URL('data/pool.json', root), JSON.stringify(result.pool));
    await writeFile(new URL('data/anilist-series.json', root), JSON.stringify(result.series));
  }
}
