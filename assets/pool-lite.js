// Compact transport format for data/pool-lite.json (written by scripts/split_pool.mjs, read by app.js).
// Two lossless steps cut the file by about a quarter (5.5 → 4.0 MB; ~6% after gzip) and speed up parsing:
//  • the most common media URL prefixes become "~<n>" (e.g. "~1abc.jpg" = TMDB w1280 + "abc.jpg");
//  • character/characterAliases/characterImage/popularCharacter are dropped when they only repeat
//    characters[0], and restored on load.
// unpackLite(packLite(pool)) returns exactly the original pool (tests/pool_lite.test.js).
export const PREFIXES = [
  'https://s4.anilist.co/file/anilistcdn/character/large/',
  'https://image.tmdb.org/t/p/w1280/',
  'https://a.animethemes.moe/',
  'https://v.animethemes.moe/',
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/',
  'https://anilist.co/',
];
const MARK = /^~(\d)/;
const FIRST = [
  ['character', (c) => c.name],
  ['popularCharacter', (c) => c.name],
  ['characterImage', (c) => c.image],
  ['characterAliases', (c) => c.aliases],
];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function mapStrings(value, fn) {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, fn)]));
  return value;
}
function shrink(text) {
  if (MARK.test(text)) throw new Error('Pool strings may not start with "~<digit>": ' + text);
  const i = PREFIXES.findIndex((prefix) => text.startsWith(prefix));
  return i < 0 ? text : '~' + i + text.slice(PREFIXES[i].length);
}
const grow = (text) => {
  const match = MARK.exec(text);
  return match && PREFIXES[match[1]] ? PREFIXES[match[1]] + text.slice(2) : text;
};

export function packLite(pool) {
  const dedupe = (entry) => {
    const first = entry.characters?.[0];
    if (!first) return entry;
    const out = {...entry};
    for (const [key, of] of FIRST) if (key in out && same(out[key], of(first))) delete out[key];
    return out;
  };
  const packed = {...pool, anime: pool.anime.map(dedupe)};
  if (pool.legacy)
    packed.legacy = Object.fromEntries(Object.entries(pool.legacy).map(([id, entry]) => [id, dedupe(entry)]));
  return {...mapStrings(packed, shrink), compact: 1};
}

export function unpackLite(lite) {
  if (lite?.compact !== 1) return lite;
  const {compact, ...rest} = lite;
  const pool = mapStrings(rest, grow);
  const restore = (entry) => {
    const first = entry.characters?.[0];
    if (first) for (const [key, of] of FIRST) if (!(key in entry)) entry[key] = structuredClone(of(first));
    return entry;
  };
  pool.anime.forEach(restore);
  if (pool.legacy) Object.values(pool.legacy).forEach(restore);
  return pool;
}
