const SHORT_FORMATS = new Set(['MOVIE', 'OVA', 'TV_SHORT', 'SPECIAL']);
const CONTINUATIONS = new Set(['SEQUEL', 'PREQUEL']);
const ATTACHED = new Set(['SIDE_STORY', 'PARENT', 'SUMMARY']);
const FRANCHISE = new Set(['SPIN_OFF', 'ALTERNATIVE', 'PARENT']);
const QUALIFIER = /^(?:movie|film|season|ova|special|final|gekijouban|gekijoban)$/;

const titleWords = (title) =>
  String(title || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .match(/[\p{L}\p{N}]+/gu) || [];

export function titleStem(title) {
  const words = titleWords(title);
  if (['gekijouban', 'gekijoban'].includes(words[0])) words.shift();
  const suffix = words.findIndex((word, i) => i > 0 && QUALIFIER.test(word));
  const stem = suffix > 0 ? words.slice(0, suffix) : words;
  if (stem.at(-1) === 'the') stem.pop();
  while (stem.length > 1 && /^(?:\d+(?:st|nd|rd|th)?|[ivx]{1,5})$/.test(stem.at(-1))) stem.pop();
  return stem.join(' ');
}

function relatedTitles(left, right) {
  const a = titleWords(left),
    b = titleWords(right);
  let shared = 0;
  while (a[shared] && a[shared] === b[shared]) shared++;
  const stem = titleStem(left);
  if (stem.length >= 5 && stem === titleStem(right)) return true;
  const prefix = a.slice(0, shared).join(' ');
  return shared >= 2 && prefix.length >= 16 && prefix.length >= 0.6 * Math.min(a.join(' ').length, b.join(' ').length);
}

export function seriesKeys(media, overrides = {}, existingGroups = []) {
  const byId = new Map(media.map((entry) => [entry.id, entry]));
  const parents = new Map();
  function find(id) {
    if (!parents.has(id)) parents.set(id, id);
    if (parents.get(id) !== id) parents.set(id, find(parents.get(id)));
    return parents.get(id);
  }
  const splits = (overrides.split || []).flatMap((ids) =>
    ids.flatMap((id, i) => ids.slice(i + 1).map((other) => [id, other])),
  );
  function join(a, b) {
    const rootA = find(a),
      rootB = find(b);
    if (rootA === rootB) return;
    if (
      splits.some(([left, right]) => {
        const x = find(left),
          y = find(right);
        return (x === rootA && y === rootB) || (x === rootB && y === rootA);
      })
    )
      return;
    parents.set(Math.max(rootA, rootB), Math.min(rootA, rootB));
  }
  for (const ids of existingGroups) for (const id of ids.slice(1)) join(ids[0], id);
  for (const m of media) {
    find(m.id);
    for (const {node, relationType} of m.relations?.edges || []) {
      if (node?.type !== 'ANIME') continue;
      const other = byId.get(node.id);
      find(node.id);
      const short = SHORT_FORMATS.has(m.format) || SHORT_FORMATS.has(other?.format);
      const matching =
        other &&
        (relatedTitles(m.title?.romaji, other.title?.romaji) || relatedTitles(m.title?.english, other.title?.english));
      if (
        CONTINUATIONS.has(relationType) ||
        (ATTACHED.has(relationType) && short) ||
        (FRANCHISE.has(relationType) && matching)
      )
        join(m.id, node.id);
    }
  }
  // An explicit split prevents transitive paths from putting those IDs back together.
  for (const ids of overrides.merge || []) for (const id of ids.slice(1)) join(ids[0], id);
  return new Map([...parents.keys()].map((id) => [id, 'al-series-' + find(id)]));
}

export function mergeMembers(members, preserveStills = false) {
  const main = {...members[0]};
  const lists = members.map((m) => m.screenshots || []);
  const shots = preserveStills ? [...lists[0]] : [];
  const sources = preserveStills ? lists.slice(1) : lists;
  for (let i = 0; shots.length < 9 && sources.some((list) => list[i]); i++) {
    for (const list of sources) if (list[i] && !shots.includes(list[i]) && shots.length < 9) shots.push(list[i]);
  }
  main.screenshots = shots;
  main.aliases = [
    ...new Set(
      members
        .flatMap((m) => [
          m.title,
          m.englishTitle,
          m.japaneseTitle,
          m.romajiTitle,
          m.alternativeTitle,
          ...(m.aliases || []),
        ])
        .filter(Boolean),
    ),
  ];
  main.opening ||= members.find((m) => m.opening)?.opening || null;
  main.ending ||= members.find((m) => m.ending)?.ending || null;
  const seen = new Set();
  main.characters = members
    .flatMap((m) => m.characters || [])
    .filter((c) => !seen.has(c.id) && seen.add(c.id))
    .slice(0, Math.max(6, main.characters?.length || 0));
  Object.assign(main, {
    character: main.characters[0]?.name || '',
    characterAliases: main.characters[0]?.aliases || [],
    characterImage: main.characters[0]?.image || null,
    popularCharacter: main.characters[0]?.name || main.popularCharacter || '',
    seasons: members.reduce((count, m) => count + (m.seasons || 1), 0),
    anilistIds: [...new Set(members.flatMap((m) => m.anilistIds || [m.anilistId]))].sort((a, b) => a - b),
  });
  delete main.series;
  return main;
}
