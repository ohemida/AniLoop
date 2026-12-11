// Adds Chinese (donghua) and Korean animation to data/pool.json without rebuilding the pool.
//
// The full build (build_open_pool.mjs) only asks AniList for Japanese anime. This script asks for the other
// countries, merges seasons into one entry like the build does, and keeps a series when its most popular member
// is at least as popular as the least popular anime the build takes (rank LIMIT of the Japanese list). Themes
// come from AnimeThemes, screenshots from TMDB (Chinese/Korean originals), characters and clues from AniList.
// New entries are inserted at their popularity rank and take the difficulty of the band they land in.
// Entries already in the pool (by AniList id) are skipped, so the script can be re-run.
//
//   TMDB_API_KEY=... node scripts/add_donghua.mjs [--dry]     # then: node scripts/split_pool.mjs
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mergeMembers, seriesKeys} from './series_pool.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, '.runtime/pool-build');
const COUNTRIES = ['CN', 'KR', 'TW'];
const LIMIT = 2500;
const FLOOR = 8000; // sequels below the threshold are still fetched so they merge into their series
const AGENT = 'AniLoop-pool-builder/1.0';
// Common English spellings players type that AniList does not list.
const EXTRA_ALIASES = {'Lord of Mysteries': ['Lord of the Mysteries'], 'Mo Dao Zu Shi': ['MDZS'], 'Tian Guan Ci Fu': ['TGCF']};
// TMDB matched the wrong show (The Outcast: the live-action drama): no Screenshots round for these.
const NO_STILLS = new Set(['Yi Ren Zhi Xia', 'Aishen Qiaokeli-ING...']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cached = async (name, fallback) => JSON.parse(await readFile(path.join(cacheDir, name), 'utf8').catch(() => 'null')) ?? fallback;
const save = async (name, value) => {
  await mkdir(cacheDir, {recursive: true});
  await writeFile(path.join(cacheDir, name), JSON.stringify(value));
};

async function fetchJSON(url, options = {}, tries = 5) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {...options, headers: {'User-Agent': AGENT, Accept: 'application/json', ...options.headers}});
    if (response.ok) return response.json();
    if (attempt >= tries || ![429, 500, 502, 503, 504].includes(response.status))
      throw new Error(`${response.status} ${response.statusText} for ${url.split('?')[0]}`);
    await sleep(Number(response.headers.get('retry-after')) * 1000 || 4000 * attempt);
  }
}
const anilist = async (query, variables) => {
  await sleep(2200);
  const data = await fetchJSON('https://graphql.anilist.co', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({query, variables}),
  });
  if (data.errors?.length) throw new Error(data.errors[0].message);
  return data.data;
};

const FIELDS = `id idMal format episodes popularity favourites averageScore countryOfOrigin
  title { romaji english native } synonyms
  startDate { year } source(version: 3) genres description(asHtml: false)
  coverImage { extraLarge large }
  studios(isMain: true) { nodes { name } }
  tags { name rank isMediaSpoiler isGeneralSpoiler }
  relations { edges { relationType node { id type } } }
  characters(sort: FAVOURITES_DESC, perPage: 8) {
    edges { role node { id favourites name { full native alternative } image { large } } }
  }`;

// ---------- Threshold: popularity of the Japanese anime at rank LIMIT ----------
const THRESHOLD_QUERY = `query ($page: Int) { Page(page: $page, perPage: 50) {
  media(type: ANIME, sort: POPULARITY_DESC, isAdult: false, countryOfOrigin: "JP", format_in: [TV, MOVIE, ONA, TV_SHORT]) { popularity } } }`;
const threshold = (await anilist(THRESHOLD_QUERY, {page: LIMIT / 50})).Page.media.at(-1).popularity;
console.log(`Threshold: popularity ${threshold} (Japanese rank ${LIMIT})`);

// ---------- Stage 1: AniList media per country ----------
const MEDIA_QUERY = `query ($page: Int, $country: CountryCode, $floor: Int) { Page(page: $page, perPage: 50) {
  pageInfo { hasNextPage }
  media(type: ANIME, sort: POPULARITY_DESC, isAdult: false, countryOfOrigin: $country, format_in: [TV, MOVIE, ONA, TV_SHORT],
        popularity_greater: $floor) { ${FIELDS} } } }`;
const media = [];
for (const country of COUNTRIES) {
  for (let page = 1; ; page++) {
    const data = (await anilist(MEDIA_QUERY, {page, country, floor: FLOOR})).Page;
    media.push(...data.media);
    if (!data.pageInfo.hasNextPage) break;
  }
}
console.log(`AniList: ${media.length} titles from ${COUNTRIES.join('/')} above popularity ${FLOOR}`);

const poolFile = path.join(root, 'data/pool.json');
const raw = await readFile(poolFile, 'utf8');
const pool = JSON.parse(raw);
const known = new Set(pool.anime.flatMap((e) => e.anilistIds || [e.anilistId]));
const overrides = JSON.parse(await readFile(path.join(root, 'data/series-overrides.json'), 'utf8'));
const keys = seriesKeys(media, overrides);
const groups = new Map();
for (const m of media) {
  const key = keys.get(m.id) || 'al-' + m.id;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(m);
}
const chosen = [...groups.values()].filter(
  (members) => Math.max(...members.map((m) => m.popularity)) >= threshold && !members.some((m) => known.has(m.id)),
);
const wanted = chosen.flat();
console.log(`${chosen.length} series (${wanted.length} titles) clear the threshold and are not in the pool yet`);

// ---------- Stage 2: AnimeThemes ----------
const THEMES_QUERY = `query ($ids: [Int!]) {
  findAnimeByExternalSite(site: MAL, id: $ids) {
    resources { nodes { externalId site } }
    animethemes {
      type sequence
      song { title { romaji } performances { artist { ... on Artist { name { main } } } } }
      animethemeentries { nsfw spoiler videos { nodes { link nc audio { link } } } }
    }
  }
}`;
const themeMap = await cached('themes.json', {});
const todo = wanted.filter((m) => m.idMal && !(m.idMal in themeMap));
for (let i = 0; i < todo.length; i += 25) {
  const batch = todo.slice(i, i + 25);
  const data = await fetchJSON('https://graphql.animethemes.moe/', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({query: THEMES_QUERY, variables: {ids: batch.map((m) => m.idMal)}}),
  });
  for (const m of batch) themeMap[m.idMal] = [];
  for (const anime of data.data?.findAnimeByExternalSite || []) {
    const mal = anime.resources?.nodes?.find((r) => r.site === 'MAL')?.externalId;
    if (!mal) continue;
    themeMap[mal] = (anime.animethemes || []).map((t) => {
      const entries = t.animethemeentries || [],
        entry = entries.find((e) => !e.nsfw && !e.spoiler && e.videos?.nodes?.length) || entries[0],
        videos = entry?.videos?.nodes || [],
        video = videos.find((v) => !v.nc) || videos[0];
      return {
        type: t.type,
        sequence: t.sequence || 1,
        song: t.song?.title?.romaji || '',
        artist: (t.song?.performances || []).map((p) => p.artist?.name?.main).filter(Boolean).join(', '),
        video: video?.link || null,
        audio: video?.audio?.link || null,
        safe: !!entry && !entry.nsfw && !entry.spoiler,
      };
    });
  }
  await save('themes.json', themeMap);
  await sleep(1000);
}

// ---------- Stage 3: TMDB stills (Chinese/Korean originals) ----------
const stillMap = await cached('tmdb.json', {});
const key = process.env.TMDB_API_KEY;
if (!key) console.log('TMDB: no TMDB_API_KEY set, skipping screenshots.');
else {
  const auth = key.length > 40 ? {headers: {Authorization: 'Bearer ' + key}, query: ''} : {headers: {}, query: 'api_key=' + key};
  const api = (p, params = '') =>
    fetchJSON(`https://api.themoviedb.org/3${p}?${[auth.query, params].filter(Boolean).join('&')}`, {headers: auth.headers});
  for (const m of wanted) {
    if (m.id in stillMap) continue;
    const movie = m.format === 'MOVIE',
      year = m.startDate?.year;
    let stills = [];
    try {
      const find = async (query, withYear) => {
        if (!query) return null;
        const search = await api(
          movie ? '/search/movie' : '/search/tv',
          `query=${encodeURIComponent(query)}${withYear && year ? (movie ? '&year=' : '&first_air_date_year=') + year : ''}`,
        );
        return search.results?.find((r) => ['zh', 'cn', 'ko', 'ja'].includes(r.original_language)) || null;
      };
      const title = m.title.english || m.title.romaji;
      const base = title.replace(/[\s:-]*(season \d+|s\d+|\d+(st|nd|rd|th) season|part \d+|final season.*)$/i, '').trim();
      const hit =
        (await find(title, true)) ||
        (await find(title, false)) ||
        (base !== title ? await find(base, false) : null) ||
        (await find(m.title.native, false)) ||
        (await find(m.title.romaji, false));
      if (hit && movie) {
        const images = await api(`/movie/${hit.id}/images`, 'include_image_language=null');
        stills = (images.backdrops || []).map((b) => b.file_path);
      } else if (hit) {
        const show = await api(`/tv/${hit.id}`),
          seasons = (show.seasons || []).filter((s) => s.season_number > 0),
          match = seasons.find((s) => year && String(s.air_date || '').startsWith(String(year))) || seasons[0];
        if (match) {
          const season = await api(`/tv/${hit.id}/season/${match.season_number}`);
          stills = (season.episodes || []).map((e) => e.still_path).filter(Boolean);
        }
      }
    } catch (error) {
      console.log(`  TMDB ${m.title.romaji}: ${error.message}`);
    }
    const pick = stills.length <= 6 ? stills : [0, 1, 2, 3, 4, 5].map((k) => stills[Math.floor(((k + 0.5) * stills.length) / 6)]);
    stillMap[m.id] = pick.map((p) => 'https://image.tmdb.org/t/p/w1280' + p);
    await sleep(120);
  }
  await save('tmdb.json', stillMap);
}

// ---------- Stage 4: popularity of the current pool, to place new entries ----------
const POP_QUERY = `query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) { media(id_in: $ids) { id popularity } } }`;
const popularity = await cached('pool-popularity.json', {});
const missing = [...known].filter((id) => !(id in popularity));
for (let i = 0; i < missing.length; i += 50) {
  const ids = missing.slice(i, i + 50);
  for (const id of ids) popularity[id] = 0;
  for (const m of (await anilist(POP_QUERY, {ids, page: 1})).Page.media) popularity[m.id] = m.popularity;
  if ((i / 50) % 10 === 9) console.log(`Pool popularity: ${Math.min(i + 50, missing.length)} / ${missing.length}`);
}
await save('pool-popularity.json', popularity);
const entryPop = (e) => Math.max(0, ...(e.anilistIds || [e.anilistId]).map((id) => popularity[id] || 0));

// ---------- Stage 5: assemble (same shape as build_open_pool.mjs) ----------
const SOURCE = {
  ORIGINAL: 'Original', MANGA: 'Manga', LIGHT_NOVEL: 'Light novel', VISUAL_NOVEL: 'Visual novel', VIDEO_GAME: 'Game',
  GAME: 'Game', NOVEL: 'Novel', WEB_NOVEL: 'Web novel', DOUJINSHI: 'Manga', ANIME: 'Original', COMIC: 'Manga',
  MULTIMEDIA_PROJECT: 'Mixed media', PICTURE_BOOK: 'Picture book', LIVE_ACTION: 'Other', OTHER: 'Other',
};
const clean = (text) =>
  String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\(Source:[^)]*\)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const pickTags = (list) => {
  const usable = (list || []).filter((t) => !t.isMediaSpoiler && t.rank >= 50);
  return [...usable.filter((t) => t.name === 'Isekai'), ...usable.filter((t) => t.name !== 'Isekai')];
};
function entryOf(m) {
  const tags = pickTags(m.tags);
  const characters = (m.characters?.edges || [])
    .filter((e) => ['MAIN', 'SUPPORTING'].includes(e.role) && e.node.image?.large && !/default\.jpg/.test(e.node.image.large))
    .slice(0, 6)
    .map((e) => ({
      id: 'al' + e.node.id,
      name: e.node.name.full,
      aliases: [e.node.name.full, e.node.name.native, ...(e.node.name.alternative || [])].filter(Boolean),
      image: e.node.image.large,
      favourites: e.node.favourites || 0,
    }));
  const music = (type) => {
    const t = (themeMap[m.idMal] || [])
      .filter((x) => x.type === type && x.safe !== false && (x.video || x.audio))
      .sort((a, b) => a.sequence - b.sequence)[0];
    if (!t) return null;
    return {
      demo: false, audio: t.audio, video: t.video, fullLength: true, videoStartFraction: 0, song: t.song, artist: t.artist,
      ...(type === 'OP' ? {videoWindow: {startFraction: 0.35, endFraction: 0.65}} : {}),
    };
  };
  const titles = [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])].filter(Boolean);
  return {
    id: 'al-' + m.id,
    anilistId: m.id,
    title: m.title.romaji,
    englishTitle: m.title.english || '',
    japaneseTitle: m.title.native || '',
    aliases: [...new Set([...titles, ...(EXTRA_ALIASES[m.title.english] || []), ...(EXTRA_ALIASES[m.title.romaji] || [])])],
    year: m.startDate?.year ?? null,
    studio: m.studios?.nodes?.[0]?.name || '',
    source: SOURCE[m.source] || 'Other',
    score: Number.isFinite(m.averageScore) ? Math.round(m.averageScore) / 10 : null,
    scoreSource: 'AniList',
    genres: m.genres || [],
    tags: tags.slice(0, 5).map((t) => t.name),
    secondary: tags.slice(5, 17).map((t) => t.name),
    synopsis: clean(m.description),
    cover: m.coverImage?.extraLarge || m.coverImage?.large || null,
    screenshots: stillMap[m.id] || [],
    opening: music('OP'),
    ending: music('ED'),
    characters,
    malLink: m.idMal ? `https://myanimelist.net/anime/${m.idMal}` : '',
    clueSource: 'https://anilist.co/',
  };
}
const ownedCharacters = new Set(pool.anime.flatMap((e) => e.characters.map((c) => c.id)));
const added = chosen.map((members) => {
  members.sort((a, b) => (a.startDate?.year ?? 9999) - (b.startDate?.year ?? 9999) || b.popularity - a.popularity);
  // The series is named after its most popular member's first season, like the build: earliest year first.
  const entry = members.length > 1 ? mergeMembers(members.map(entryOf)) : {...entryOf(members[0]), anilistIds: [members[0].id]};
  entry.characters = entry.characters.filter((c) => !ownedCharacters.has(c.id));
  entry._pop = Math.max(...members.map((m) => m.popularity));
  return entry;
});

// Insert at popularity rank; difficulty follows the band (Easy / Medium / Hard thirds of the current pool order).
const band = (i, n) => (i < n / 3 ? 'Easy' : i < (2 * n) / 3 ? 'Medium' : 'Hard');
const anime = [...pool.anime];
for (const entry of added.sort((a, b) => b._pop - a._pop)) {
  let at = anime.findIndex((e) => (e._new ? e._pop : entryPop(e)) < entry._pop);
  if (at < 0) at = anime.length;
  entry._new = true;
  anime.splice(at, 0, entry);
}
const n = anime.length;
const favRank = added.flatMap((e) => e.characters).sort((a, b) => b.favourites - a.favourites).map((c) => c.id);
anime.forEach((e, i) => {
  if (!e._new) return;
  const level = band(i, n);
  if (e.screenshots.length < 3 || NO_STILLS.has(e.title)) e.screenshots = [];
  e.difficulty = {screenshot: level, anidle: level};
  if (e.opening) e.opening = {...e.opening, difficulty: level};
  if (e.ending) e.ending = {...e.ending, difficulty: level};
  e.characters = e.characters.map(({favourites, ...c}) => ({...c, difficulty: band(favRank.indexOf(c.id), favRank.length)}));
  Object.assign(e, {
    character: e.characters[0]?.name || '',
    characterAliases: e.characters[0]?.aliases || [],
    characterImage: e.characters[0]?.image || null,
    popularCharacter: e.characters[0]?.name || '',
  });
  console.log(
    `${String(i).padStart(4)} ${level.padEnd(6)} ${e.englishTitle || e.title} · ${e.seasons || 1} season(s) · ` +
      `${e.screenshots.length} stills · OP ${e.opening ? 'yes' : 'no'} · ED ${e.ending ? 'yes' : 'no'} · ${e.characters.length} characters`,
  );
  delete e._new;
  delete e._pop;
});
if (process.argv.includes('--dry')) process.exit(0);
await writeFile(poolFile, JSON.stringify({...pool, anime}) + (raw.endsWith('\n') ? '\n' : ''));
const seriesFile = path.join(root, 'data/anilist-series.json');
const series = JSON.parse(await readFile(seriesFile, 'utf8'));
for (const e of added) if (e.seasons) series[e.id] = e.anilistIds;
await writeFile(seriesFile, JSON.stringify(series));
console.log(`Added ${added.length} series; pool now has ${anime.length} anime.`);
