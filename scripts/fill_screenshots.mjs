// Fills empty `screenshots` in data/pool.json from TMDB, without rebuilding the pool.
//
// The full build only accepts TMDB results whose original language is Japanese, which misses co-productions
// (Cyberpunk: Edgerunners, Scott Pilgrim Takes Off, Lazarus) and titles TMDB lists under another name. This
// script also tries the English title, aliases and movie search; a non-Japanese result is only accepted
// when its first air/release year is within one year of the pool entry. Like the build, an entry needs at
// least three stills, spread across the season.
//
//   TMDB_API_KEY=... node scripts/fill_screenshots.mjs     # then: node scripts/split_pool.mjs
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const key = process.env.TMDB_API_KEY;
if (!key) throw new Error('Set TMDB_API_KEY first.');
const auth = key.length > 40 ? {headers: {Authorization: 'Bearer ' + key}, query: ''} : {headers: {}, query: 'api_key=' + key};
async function api(p, params = '') {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`https://api.themoviedb.org/3${p}?${[auth.query, params].filter(Boolean).join('&')}`, {
      headers: auth.headers,
    });
    if (response.ok) return response.json();
    if (attempt >= 4 || response.status !== 429) throw new Error(`TMDB ${response.status} ${p}`);
    await sleep(1500 * attempt);
  }
}
const yearOf = (r) => Number(String(r.first_air_date || r.release_date || '').slice(0, 4)) || null;
export function acceptable(result, year) {
  if (!result) return false;
  const y = yearOf(result);
  if (result.original_language === 'ja') return !year || !y || Math.abs(y - year) <= 3;
  return Boolean(year && y && Math.abs(y - year) <= 1);
}
export const spread = (stills) =>
  stills.length <= 6 ? stills : [0, 1, 2, 3, 4, 5].map((k) => stills[Math.floor(((k + 0.5) * stills.length) / 6)]);

async function stillsFor(entry) {
  const names = [...new Set([entry.englishTitle, entry.title, ...(entry.aliases || [])].filter(Boolean))].slice(0, 5);
  for (const kind of ['tv', 'movie'])
    for (const name of names) {
      const search = await api(`/search/${kind}`, 'query=' + encodeURIComponent(name));
      const hit = (search.results || []).find((r) => r.original_language === 'ja' && acceptable(r, entry.year)) ||
        (search.results || []).find((r) => acceptable(r, entry.year));
      await sleep(120);
      if (!hit) continue;
      let stills = [];
      if (kind === 'movie') {
        const images = await api(`/movie/${hit.id}/images`, 'include_image_language=null');
        stills = (images.backdrops || []).map((b) => b.file_path);
      } else {
        const show = await api(`/tv/${hit.id}`),
          seasons = (show.seasons || []).filter((s) => s.season_number > 0),
          match = seasons.find((s) => entry.year && String(s.air_date || '').startsWith(String(entry.year))) || seasons[0];
        if (match) {
          const season = await api(`/tv/${hit.id}/season/${match.season_number}`);
          stills = (season.episodes || []).map((e) => e.still_path).filter(Boolean);
        }
      }
      if (stills.length >= 3)
        return {stills: spread(stills).map((p) => 'https://image.tmdb.org/t/p/w1280' + p), hit, kind, name};
    }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(root, 'data/pool.json');
  const pool = JSON.parse(await readFile(file, 'utf8'));
  const todo = pool.anime.filter((e) => !(e.screenshots || []).length);
  let filled = 0;
  for (const entry of todo) {
    let found = null;
    try {
      found = await stillsFor(entry);
    } catch (error) {
      console.log(`  ${entry.title}: ${error.message}`);
    }
    if (found) {
      entry.screenshots = found.stills;
      filled++;
      console.log(
        `+ ${entry.title} (${entry.year}) <- TMDB ${found.kind} "${found.hit.name || found.hit.title}" (${yearOf(found.hit)}, ${found.hit.original_language}) · ${found.stills.length}`,
      );
    } else console.log(`- ${entry.title} (${entry.year}): no match with 3+ stills`);
  }
  await writeFile(file, JSON.stringify(pool));
  console.log(`Filled ${filled} / ${todo.length}`);
}
