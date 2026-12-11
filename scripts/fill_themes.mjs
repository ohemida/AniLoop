// Fills missing openings/endings in data/pool.json from AnimeThemes, without rebuilding the pool.
//
// The full build (build_open_pool.mjs) skips a theme when every AnimeThemes video of it is flagged NSFW or
// spoiler. Those flags describe the picture, not the song, so this script uses the audio track alone for
// them (`video: null`, `audioOnly: true`): the round plays the song and never shows the flagged video.
// Titles AnimeThemes has no theme for (mostly films) stay without one.
//
//   node scripts/fill_themes.mjs            # then: node scripts/split_pool.mjs
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENT = 'AniLoop-pool-builder/1.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const QUERY = `query ($ids: [Int!]) {
  findAnimeByExternalSite(site: MAL, id: $ids) {
    resources { nodes { externalId site } }
    animethemes {
      type sequence
      song { title { romaji } performances { artist { ... on Artist { name { main } } } } }
      animethemeentries { nsfw spoiler videos { nodes { link nc audio { link } } } }
    }
  }
}`;

async function post(body, tries = 5) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch('https://graphql.animethemes.moe/', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'User-Agent': AGENT},
      body: JSON.stringify(body),
    });
    if (response.ok) return response.json();
    if (attempt >= tries || ![429, 500, 502, 503, 504].includes(response.status))
      throw new Error(`AnimeThemes ${response.status}`);
    await sleep(2000 * attempt);
  }
}

/** Best theme of one type: a safe video if any, otherwise the audio of a flagged one. */
export function pickTheme(themes, type) {
  const candidates = themes.filter((t) => t.type === type).sort((a, b) => (a.sequence || 1) - (b.sequence || 1));
  const songOf = (t) => ({
    song: t.song?.title?.romaji || '',
    artist: (t.song?.performances || [])
      .map((p) => p.artist?.name?.main)
      .filter(Boolean)
      .join(', '),
  });
  for (const t of candidates) {
    const safe = (t.animethemeentries || []).find((e) => !e.nsfw && !e.spoiler && e.videos?.nodes?.length);
    if (!safe) continue;
    const videos = safe.videos.nodes,
      video = videos.find((v) => !v.nc) || videos[0];
    if (video?.link || video?.audio?.link) return {...songOf(t), video: video.link || null, audio: video.audio?.link || null};
  }
  for (const t of candidates)
    for (const e of t.animethemeentries || [])
      for (const v of e.videos?.nodes || [])
        if (v.audio?.link) return {...songOf(t), video: null, audio: v.audio.link, audioOnly: true};
  return null;
}

export function themeClip(theme, type, difficulty) {
  return {
    demo: false,
    audio: theme.audio,
    video: theme.video,
    ...(theme.audioOnly ? {audioOnly: true} : {}),
    fullLength: true,
    videoStartFraction: 0,
    song: theme.song,
    artist: theme.artist,
    difficulty,
    ...(type === 'OP' && theme.video ? {videoWindow: {startFraction: 0.35, endFraction: 0.65}} : {}),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(root, 'data/pool.json');
  const pool = JSON.parse(await readFile(file, 'utf8'));
  const mal = (entry) => Number((entry.malLink || '').match(/\/anime\/(\d+)/)?.[1]) || null;
  const todo = pool.anime.filter((e) => (!e.opening || !e.ending) && mal(e));
  const themesByMal = new Map();
  for (let i = 0; i < todo.length; i += 25) {
    const batch = todo.slice(i, i + 25);
    const data = await post({query: QUERY, variables: {ids: batch.map(mal)}});
    if (data.errors?.length) throw new Error(data.errors[0].message);
    for (const anime of data.data?.findAnimeByExternalSite || []) {
      const id = Number(anime.resources?.nodes?.find((r) => r.site === 'MAL')?.externalId);
      if (id) themesByMal.set(id, anime.animethemes || []);
    }
    console.log(`AnimeThemes: ${Math.min(i + 25, todo.length)} / ${todo.length}`);
    await sleep(1000);
  }
  const added = {opening: {video: 0, audio: 0}, ending: {video: 0, audio: 0}};
  for (const entry of todo) {
    const themes = themesByMal.get(mal(entry)) || [];
    const level = entry.difficulty?.anidle || entry.difficulty?.screenshot || 'Medium';
    for (const [key, type] of [
      ['opening', 'OP'],
      ['ending', 'ED'],
    ]) {
      if (entry[key]) continue;
      const theme = pickTheme(themes, type);
      if (!theme) continue;
      entry[key] = themeClip(theme, type, level);
      added[key][theme.audioOnly ? 'audio' : 'video']++;
    }
  }
  await writeFile(file, JSON.stringify(pool));
  const count = (key) => pool.anime.filter((e) => e[key]).length;
  console.log('Added', JSON.stringify(added));
  console.log(`Now: openings ${count('opening')} / ${pool.anime.length}, endings ${count('ending')} / ${pool.anime.length}`);
}
