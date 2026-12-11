// Adds each pool character's Japanese voice actor (`voice`) from AniList, for the Characters voice clue.
// Looks the characters up on every AniList media of the entry (merged seasons included) and keeps the most
// relevant Japanese voice actor. Characters without one simply have no voice clue.
//   node scripts/fill_voices.mjs            # then: node scripts/split_pool.mjs
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const QUERY = `query ($ids: [Int], $page: Int) {
  Page(page: $page, perPage: 10) { media(id_in: $ids, type: ANIME) { id
    characters(perPage: 25, sort: [ROLE, RELEVANCE]) { edges { node { id }
      voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { name { full } } } } } }
}`;

async function post(variables, tries = 6) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Accept: 'application/json'},
      body: JSON.stringify({query: QUERY, variables}),
    });
    if (response.ok) return response.json();
    if (attempt >= tries || ![429, 500, 502, 503].includes(response.status)) throw new Error('AniList ' + response.status);
    const wait = Number(response.headers.get('retry-after')) || 10 * attempt;
    await sleep(wait * 1000);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(root, 'data/pool.json');
  const pool = JSON.parse(await readFile(file, 'utf8'));
  const mediaIds = [...new Set(pool.anime.flatMap((e) => [e.anilistId, ...(e.anilistIds || [])]).filter(Number.isInteger))];
  const voices = new Map(); // 'al<character id>' -> name
  for (let i = 0; i < mediaIds.length; i += 10) {
    const {data, errors} = await post({ids: mediaIds.slice(i, i + 10), page: 1});
    if (errors?.length) throw new Error(errors[0].message);
    for (const media of data.Page.media)
      for (const edge of media.characters?.edges || []) {
        const name = edge.voiceActors?.[0]?.name?.full;
        const id = 'al' + edge.node.id;
        if (name && !voices.has(id)) voices.set(id, name);
      }
    if ((i / 10) % 20 === 0) console.log(`AniList: ${Math.min(i + 10, mediaIds.length)} / ${mediaIds.length}`);
    await sleep(2200);
  }
  let characters = 0,
    voiced = 0;
  for (const entry of pool.anime)
    for (const character of entry.characters || []) {
      characters++;
      const voice = voices.get(character.id);
      if (voice) {
        character.voice = voice;
        voiced++;
      }
    }
  await writeFile(file, JSON.stringify(pool));
  console.log(`Voice actors: ${voiced} / ${characters} characters`);
}
