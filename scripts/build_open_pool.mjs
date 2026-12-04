// Builds the anime pool only from open sources:
//   AniList (GraphQL API)      — anime selection (by popularity), titles, studios, source, score, genres, tags,
//                                synopsis, cover, characters, sequel relations
//   AnimeThemes (REST API)     — opening/ending songs with video/audio links
//   TMDB (REST API, key)       — episode stills / movie backdrops for the Screenshots category
// Every stage caches its responses in .runtime/pool-build/, so the build can be resumed. The result is written
// to data/pool.open.json; replacing data/pool.json is a separate, deliberate step.
//
//   node scripts/build_open_pool.mjs [--limit 2500] [--stage anilist|themes|tmdb|assemble|all]
//   TMDB needs the environment variable TMDB_API_KEY (v3 key or v4 read token). It is never written anywhere.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, '.runtime/pool-build');
const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const LIMIT = Number(arg('limit', 2500));
const STAGE = arg('stage', 'all');
const AGENT = 'AniLoop-pool-builder/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cache(name, fallback) {
  try {
    return JSON.parse(await readFile(path.join(cacheDir, name), 'utf8'));
  } catch {
    return fallback;
  }
}
async function save(name, value) {
  await mkdir(cacheDir, {recursive: true});
  await writeFile(path.join(cacheDir, name), JSON.stringify(value));
}
async function fetchJSON(url, options = {}, tries = 5) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      ...options,
      headers: {'User-Agent': AGENT, Accept: 'application/json', ...options.headers},
    });
    if (response.ok) return response.json();
    if (attempt >= tries || ![429, 500, 502, 503, 504].includes(response.status))
      throw new Error(`${response.status} ${response.statusText} for ${url.split('?')[0]}`);
    const wait = Number(response.headers.get('retry-after')) * 1000 || 4000 * attempt;
    console.log(`  ${response.status}, retrying in ${Math.round(wait / 1000)} s`);
    await sleep(wait);
  }
}

// ---------- Stage 1: AniList ----------
const ANILIST_QUERY = `query ($page: Int) {
  Page(page: $page, perPage: 25) {
    pageInfo { hasNextPage }
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: false, countryOfOrigin: "JP", format_in: [TV, MOVIE, ONA, TV_SHORT]) {
      id idMal format episodes popularity favourites averageScore
      title { romaji english native } synonyms
      startDate { year } source(version: 3) genres description(asHtml: false)
      coverImage { extraLarge large }
      studios(isMain: true) { nodes { name } }
      tags { name rank isMediaSpoiler isGeneralSpoiler }
      relations { edges { relationType node { id type } } }
      characters(sort: FAVOURITES_DESC, perPage: 8) {
        edges { role node { id favourites name { full native alternative } image { large } } }
      }
    }
  }
}`;
async function anilist() {
  const got = await cache('anilist.json', {pages: 0, media: []});
  for (let page = got.pages + 1; got.media.length < LIMIT; page++) {
    const data = await fetchJSON('https://graphql.anilist.co', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query: ANILIST_QUERY, variables: {page}}),
    });
    got.media.push(...data.data.Page.media);
    got.pages = page;
    await save('anilist.json', got);
    console.log(`AniList page ${page}: ${got.media.length} anime`);
    if (!data.data.Page.pageInfo.hasNextPage) break;
    await sleep(2200); // AniList allows ~30 requests/minute while degraded
  }
  return got.media.slice(0, LIMIT);
}

// ---------- Stage 2: AnimeThemes (documented GraphQL API, looked up by MyAnimeList ID) ----------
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
async function themes(media) {
  const got = await cache('themes.json', {});
  const todo = media.filter((m) => m.idMal && !(m.idMal in got));
  for (let i = 0; i < todo.length; i += 25) {
    const batch = todo.slice(i, i + 25);
    const data = await fetchJSON('https://graphql.animethemes.moe/', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query: THEMES_QUERY, variables: {ids: batch.map((m) => m.idMal)}}),
    });
    if (data.errors?.length) throw new Error(data.errors[0].message);
    for (const m of batch) got[m.idMal] = [];
    for (const anime of data.data?.findAnimeByExternalSite || []) {
      const mal = anime.resources?.nodes?.find((r) => r.site === 'MAL')?.externalId;
      if (!mal) continue;
      got[mal] = (anime.animethemes || []).map((t) => {
        const entries = t.animethemeentries || [],
          entry = entries.find((e) => !e.nsfw && !e.spoiler && e.videos?.nodes?.length) || entries[0],
          videos = entry?.videos?.nodes || [],
          video = videos.find((v) => !v.nc) || videos[0];
        return {
          type: t.type,
          sequence: t.sequence || 1,
          song: t.song?.title?.romaji || '',
          artist: (t.song?.performances || [])
            .map((p) => p.artist?.name?.main)
            .filter(Boolean)
            .join(', '),
          video: video?.link || null,
          audio: video?.audio?.link || null,
          safe: !!entry && !entry.nsfw && !entry.spoiler,
        };
      });
    }
    await save('themes.json', got);
    console.log(`AnimeThemes: ${Math.min(i + 25, todo.length)} / ${todo.length}`);
    await sleep(1000);
  }
  return got;
}

// ---------- Stage 3: TMDB ----------
function tmdbAuth() {
  const key = process.env.TMDB_API_KEY;
  if (!key) return null;
  return key.length > 40
    ? {headers: {Authorization: 'Bearer ' + key}, query: ''}
    : {headers: {}, query: 'api_key=' + key};
}
async function tmdb(media) {
  const auth = tmdbAuth();
  const got = await cache('tmdb.json', {});
  if (!auth) {
    console.log('TMDB: no TMDB_API_KEY set, skipping screenshots.');
    return got;
  }
  const api = (p, params = '') =>
    fetchJSON(`https://api.themoviedb.org/3${p}?${[auth.query, params].filter(Boolean).join('&')}`, {
      headers: auth.headers,
    });
  let done = 0;
  for (const m of media) {
    if (m.id in got) continue;
    const title = m.title.english || m.title.romaji,
      year = m.startDate?.year,
      movie = m.format === 'MOVIE';
    let stills = [];
    try {
      const find = async (query, withYear) => {
        const search = await api(
          movie ? '/search/movie' : '/search/tv',
          `query=${encodeURIComponent(query)}${withYear && year ? (movie ? '&year=' : '&first_air_date_year=') + year : ''}`,
        );
        return search.results?.find((r) => r.original_language === 'ja') || null;
      };
      // Later seasons usually live inside one TMDB show, so retry without the year and with the base title.
      const base = title.replace(/[\s:-]*(season \d+|\d+(st|nd|rd|th) season|part \d+|final season.*)$/i, '').trim();
      const hit =
        (await find(title, true)) || (await find(title, false)) || (base !== title ? await find(base, false) : null);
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
      console.log(`  TMDB ${title}: ${error.message}`);
    }
    // Spread picks across the season so the three clues come from different episodes.
    const pick =
      stills.length <= 6 ? stills : [0, 1, 2, 3, 4, 5].map((k) => stills[Math.floor(((k + 0.5) * stills.length) / 6)]);
    got[m.id] = pick.map((p) => 'https://image.tmdb.org/t/p/w1280' + p);
    if (++done % 25 === 0) {
      await save('tmdb.json', got);
      console.log(`TMDB: ${done} looked up`);
    }
    await sleep(120);
  }
  await save('tmdb.json', got);
  return got;
}

// ---------- Stage 4: assemble ----------
const SOURCE = {
  ORIGINAL: 'Original',
  MANGA: 'Manga',
  LIGHT_NOVEL: 'Light novel',
  VISUAL_NOVEL: 'Visual novel',
  VIDEO_GAME: 'Game',
  GAME: 'Game',
  NOVEL: 'Novel',
  WEB_NOVEL: 'Web novel',
  DOUJINSHI: 'Manga',
  ANIME: 'Original',
  COMIC: 'Manga',
  MULTIMEDIA_PROJECT: 'Mixed media',
  PICTURE_BOOK: 'Picture book',
  LIVE_ACTION: 'Other',
  OTHER: 'Other',
};
const tercile = (rank, total) => (rank < total / 3 ? 'Easy' : rank < (2 * total) / 3 ? 'Medium' : 'Hard');
const clean = (text) =>
  String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\(Source:[^)]*\)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
function seriesKeys(media) {
  // Union sequel/prequel chains inside the pool: seasons of one show share a key.
  const parent = new Map(media.map((m) => [m.id, m.id])),
    find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
  // Films, shorts and recaps linked to a show as side story / parent / summary belong to that show too
  // (e.g. the Fairy Tail films). Separate TV/ONA spin-offs stay their own entry.
  const formatOf = new Map(media.map((m) => [m.id, m.format])),
    short = (id) => ['MOVIE', 'TV_SHORT', 'SPECIAL'].includes(formatOf.get(id));
  for (const m of media)
    for (const e of m.relations?.edges || []) {
      if (e.node.type !== 'ANIME' || !parent.has(e.node.id)) continue;
      const sequel = ['SEQUEL', 'PREQUEL'].includes(e.relationType),
        attached = ['SIDE_STORY', 'PARENT', 'SUMMARY'].includes(e.relationType) && (short(m.id) || short(e.node.id));
      if (sequel || attached) parent.set(find(m.id), find(e.node.id));
    }
  const groups = new Map();
  for (const m of media) groups.set(find(m.id), [...(groups.get(find(m.id)) || []), m]);
  const keys = new Map();
  for (const members of groups.values())
    if (members.length > 1) {
      const first = [...members].sort((a, b) => (a.startDate?.year || 9999) - (b.startDate?.year || 9999))[0];
      for (const m of members) keys.set(m.id, 'al-series-' + first.id);
    }
  return keys;
}
// Anidle tags: plot spoilers (isMediaSpoiler) are dropped, but "general" spoilers stay, since those usually
// describe the premise (e.g. Time Manipulation). Isekai is not an AniList genre, so it is always a main tag.
const ALWAYS_MAIN = ['Isekai'];
function pickTags(list) {
  const usable = (list || []).filter((t) => !t.isMediaSpoiler && t.rank >= 50);
  const pinned = usable.filter((t) => ALWAYS_MAIN.includes(t.name));
  return [...pinned, ...usable.filter((t) => !ALWAYS_MAIN.includes(t.name))];
}
function assemble(media, themeMap, stillMap) {
  const series = seriesKeys(media);
  const characterRank = media
    .flatMap((m) => (m.characters?.edges || []).map((e) => e.node))
    .sort((a, b) => (b.favourites || 0) - (a.favourites || 0))
    .map((c) => c.id);
  const charIndex = new Map(characterRank.map((id, i) => [id, i]));
  const anime = media.map((m, rank) => {
    const titles = [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])].filter(Boolean);
    const tags = pickTags(m.tags);
    const characters = (m.characters?.edges || [])
      .filter(
        (e) =>
          ['MAIN', 'SUPPORTING'].includes(e.role) && e.node.image?.large && !/default\.jpg/.test(e.node.image.large),
      )
      .slice(0, 6)
      .map((e) => ({
        id: 'al' + e.node.id,
        name: e.node.name.full,
        aliases: [e.node.name.full, ...(e.node.name.alternative || [])].filter(Boolean),
        image: e.node.image.large,
        difficulty: tercile(charIndex.get(e.node.id) ?? characterRank.length, characterRank.length),
      }));
    const level = tercile(rank, media.length);
    const music = (type) => {
      const t = (themeMap[m.idMal] || [])
        .filter((x) => x.type === type && x.safe !== false && (x.video || x.audio))
        .sort((a, b) => a.sequence - b.sequence)[0];
      if (!t) return null;
      return {
        demo: false,
        audio: t.audio,
        video: t.video,
        fullLength: true,
        videoStartFraction: 0,
        song: t.song,
        artist: t.artist,
        difficulty: level,
        ...(type === 'OP' ? {videoWindow: {startFraction: 0.35, endFraction: 0.65}} : {}),
      };
    };
    const entry = {
      id: 'al-' + m.id,
      anilistId: m.id,
      title: m.title.romaji,
      englishTitle: m.title.english || '',
      japaneseTitle: m.title.native || '',
      aliases: [...new Set(titles)],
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
      difficulty: {screenshot: level, anidle: level},
      opening: music('OP'),
      ending: music('ED'),
      characters,
      character: characters[0]?.name || '',
      characterAliases: characters[0]?.aliases || [],
      characterImage: characters[0]?.image || null,
      popularCharacter: characters[0]?.name || '',
      malLink: m.idMal ? `https://myanimelist.net/anime/${m.idMal}` : '',
      clueSource: 'https://anilist.co/',
    };
    if (series.has(m.id)) entry.series = series.get(m.id);
    entry._pop = m.popularity || 0;
    return entry;
  });
  return packOf(mergeSeries(anime));
}
// Seasons and sequel films of one show become a single entry: first season's title and year, every season title
// accepted as an answer, and screenshots/characters drawn from all of them.
function mergeSeries(anime) {
  const groups = new Map(),
    out = [];
  for (const e of anime) {
    if (!e.series) out.push(e);
    else groups.set(e.series, [...(groups.get(e.series) || []), e]);
  }
  for (const members of groups.values()) {
    members.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || b._pop - a._pop);
    const main = {...members[0]},
      lists = members.map((m) => m.screenshots),
      shots = [];
    for (let k = 0; shots.length < 9 && lists.some((l) => l[k]); k++)
      for (const l of lists) if (l[k] && shots.length < 9) shots.push(l[k]);
    const seen = new Set();
    main.aliases = [...new Set(members.flatMap((m) => [m.title, m.englishTitle, ...m.aliases]).filter(Boolean))];
    main.screenshots = shots;
    main.opening = main.opening || members.find((m) => m.opening)?.opening || null;
    main.ending = main.ending || members.find((m) => m.ending)?.ending || null;
    main.characters = members
      .flatMap((m) => m.characters)
      .filter((c) => !seen.has(c.id) && seen.add(c.id))
      .slice(0, 6);
    Object.assign(main, {
      character: main.characters[0]?.name || '',
      characterAliases: main.characters[0]?.aliases || [],
      characterImage: main.characters[0]?.image || null,
      popularCharacter: main.characters[0]?.name || '',
      seasons: members.length,
      anilistIds: members.map((entry) => entry.anilistId).sort((a, b) => a - b),
      _pop: Math.max(...members.map((m) => m._pop)),
    });
    delete main.series;
    out.push(main);
  }
  // Difficulty from popularity after merging (most popular third Easy, middle Medium, rest Hard).
  out.sort((a, b) => b._pop - a._pop);
  // A character belongs to one anime only: the most popular entry they appear in (crossovers, spin-offs).
  const owner = new Set();
  for (const e of out) {
    e.characters = e.characters.filter((c) => !owner.has(c.id) && owner.add(c.id));
    Object.assign(e, {
      character: e.characters[0]?.name || '',
      characterAliases: e.characters[0]?.aliases || [],
      characterImage: e.characters[0]?.image || null,
      popularCharacter: e.characters[0]?.name || e.popularCharacter,
    });
  }
  out.forEach((e, i) => {
    const level = tercile(i, out.length);
    // A screenshot question shows three different scenes, so fewer than three stills are not usable.
    if (e.screenshots.length < 3) e.screenshots = [];
    e.difficulty = {screenshot: level, anidle: level};
    if (e.opening) e.opening = {...e.opening, difficulty: level};
    if (e.ending) e.ending = {...e.ending, difficulty: level};
    delete e._pop;
  });
  return out;
}
function packOf(anime) {
  return {
    version: 1,
    key: 'open-pool-v1',
    name: 'AniLoop open pool',
    demo: false,
    builtAt: new Date().toISOString().slice(0, 10),
    sources: ['https://anilist.co/', 'https://animethemes.moe/', 'https://www.themoviedb.org/'],
    description: 'Built from AniList, AnimeThemes and TMDB. Media loads from their servers while you play.',
    anime,
  };
}

const media = await anilist();
if (STAGE === 'anilist') process.exit(0);
let themeMap = await cache('themes.json', {});
if (['themes', 'all'].includes(STAGE)) {
  try {
    themeMap = await themes(media);
  } catch (error) {
    console.log('AnimeThemes unavailable right now: ' + error.message + ' (re-run later; finished batches are cached)');
  }
}
let stillMap = await cache('tmdb.json', {});
if (['tmdb', 'all'].includes(STAGE)) stillMap = await tmdb(media);
const pool = assemble(media, themeMap, stillMap);
await writeFile(path.join(root, 'data/pool.open.json'), JSON.stringify(pool));
const count = (f) => pool.anime.filter(f).length;
console.log(
  `data/pool.open.json: ${pool.anime.length} anime · screenshots ${count((a) => a.screenshots.length >= 3)} · ` +
    `openings ${count((a) => a.opening)} · endings ${count((a) => a.ending)} · characters ${count((a) => a.characters.length)} · ` +
    `series groups ${new Set(pool.anime.map((a) => a.series).filter(Boolean)).size}`,
);
