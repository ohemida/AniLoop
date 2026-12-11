// Writes the "Airing now" themed pack for the current anime season into assets/themed-packs.json.
// Asks AniList which anime air this season and keeps the pool entries any of them belongs to (a new season
// of a long-running show counts: the pool merges seasons into one entry). Replaces the previous season's
// pack, so its id (season-<year>-<season>) and ranked leaderboard change every season.
// Run at the start of each season (January, April, July, October):
//   node scripts/seasonal_pack.mjs [--season FALL --year 2026]
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const NAMES = {WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', FALL: 'Fall'};
export const MIN_ENTRIES = 24;
export const seasonOf = (date = new Date()) => ({
  season: SEASONS[Math.floor(date.getUTCMonth() / 3)],
  year: date.getUTCFullYear(),
});

/** Pool entry ids (in pool order) that any of the season's AniList ids belongs to. */
export function seasonEntries(pool, anilistIds) {
  const wanted = new Set(anilistIds);
  return pool
    .filter((entry) => [entry.anilistId, ...(entry.anilistIds || [])].some((id) => wanted.has(id)))
    .map((entry) => entry.id);
}
export function seasonPack({season, year}, ids) {
  const name = `${NAMES[season]} ${year}`;
  return {
    id: `season-${year}-${season.toLowerCase()}`,
    name: `Airing now: ${name}`,
    description: `Anime with a new season airing in ${name}.`,
    filters: {ids},
    ranked: true,
    seasonal: true,
  };
}

async function airing({season, year}) {
  const query = `query($season: MediaSeason, $year: Int, $page: Int) {
    Page(page: $page, perPage: 50) { pageInfo { hasNextPage }
      media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { id } } }`;
  const ids = [];
  for (let page = 1; page <= 10; page++) {
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Accept: 'application/json'},
      body: JSON.stringify({query, variables: {season, year, page}}),
    });
    if (!response.ok) throw new Error('AniList ' + response.status);
    const {data} = await response.json();
    ids.push(...data.Page.media.map((m) => m.id));
    if (!data.Page.pageInfo.hasNextPage) break;
    await new Promise((r) => setTimeout(r, 2200));
  }
  return ids;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv[process.argv.indexOf('--' + name) + 1];
  const when = process.argv.includes('--season') ? {season: arg('season'), year: Number(arg('year'))} : seasonOf();
  const pool = JSON.parse(await readFile(path.join(root, 'data/pool.json'), 'utf8')).anime;
  const ids = seasonEntries(pool, await airing(when));
  if (ids.length < MIN_ENTRIES) throw new Error(`Only ${ids.length} pool entries air this season; need ${MIN_ENTRIES}.`);
  const file = path.join(root, 'assets/themed-packs.json');
  const raw = await readFile(file, 'utf8'),
    newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const packs = JSON.parse(raw).filter((pack) => !pack.seasonal);
  packs.push(seasonPack(when, ids));
  await writeFile(file, JSON.stringify(packs, null, 2).replace(/\n/g, newline) + newline);
  console.log(`${packs.at(-1).id}: ${ids.length} anime`);
}
