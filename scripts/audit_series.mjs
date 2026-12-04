import {readFile} from 'node:fs/promises';
import {titleStem} from './series_pool.mjs';

const source = process.argv[2] || new URL('../data/pool.json', import.meta.url);
const {anime} = JSON.parse(await readFile(source, 'utf8'));
const byStem = new Map();
for (const entry of anime) {
  for (const stem of new Set([entry.title, entry.englishTitle].map(titleStem))) {
    if (stem.length < 4) continue;
    if (!byStem.has(stem)) byStem.set(stem, []);
    byStem.get(stem).push(entry);
  }
}
const checked = new Set();
for (const entries of byStem.values()) {
  if (entries.length < 2) continue;
  const key = entries
    .map(({id}) => id)
    .sort()
    .join('/');
  if (checked.has(key)) continue;
  checked.add(key);
  console.log(entries.map(({id, title}) => id + ' ' + title).join(' <> '));
}
console.log(checked.size + ' possible duplicate groups across ' + anime.length + ' anime');
