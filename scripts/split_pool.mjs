// Builds the browser copy of the pool. data/pool.json stays the full source of
// truth (the Edge Function imports it); the browser loads data/pool-lite.json,
// which drops fields the client never shows up front. Synopses are only needed
// for one Anidle clue, so they live in data/synopsis.json and load lazily.
// Run after every pool update:  node scripts/split_pool.mjs
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {packLite} from '../assets/pool-lite.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DROPPED = ['synopsis', 'malLink', 'cmsId'];

export function splitPool(pool) {
  const synopses = {};
  const splitEntry = (entry) => {
    const lite = {...entry};
    if (typeof entry.synopsis === 'string' && entry.synopsis) {
      synopses[entry.id] = entry.synopsis;
      lite.hasSynopsis = true;
    }
    for (const key of DROPPED) delete lite[key];
    return lite;
  };
  const anime = pool.anime.map(splitEntry);
  const legacy =
    pool.legacy && Object.fromEntries(Object.entries(pool.legacy).map(([id, entry]) => [id, splitEntry(entry)]));
  return {lite: packLite({...pool, anime, ...(legacy && {legacy}), lite: true}), synopses};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pool = JSON.parse(await readFile(path.join(root, 'data/pool.json'), 'utf8'));
  const {lite, synopses} = splitPool(pool);
  await writeFile(path.join(root, 'data/pool-lite.json'), JSON.stringify(lite));
  await writeFile(path.join(root, 'data/synopsis.json'), JSON.stringify(synopses));
  // The Edge Function's copy: every field, packed like the browser pool to fit Supabase's deploy limit.
  await writeFile(path.join(root, 'data/pool-server.json'), JSON.stringify(packLite(pool)));
  console.log(`pool-lite.json: ${lite.anime.length} anime; synopsis.json: ${Object.keys(synopses).length} entries`);
}
