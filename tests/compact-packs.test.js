import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalogIndex} from '../catalog.js';
import {groupAnidleTags} from '../assets/anidle-tags.js';
import {packRejectReason, themedEntries, packs} from '../assets/themed-packs.js';

const entries = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url))).anime;

test('pack filters identify the first failing constraint and match without regard to case', () => {
  const entry = {
    year: 2005,
    genres: ['Action'],
    tags: ['Shounen'],
    studio: 'MADHOUSE',
    source: 'Manga',
    season: 'Spring',
  };
  const cases = [
    [{yearMin: 2006}, 'year'],
    [{yearMax: 2004}, 'year'],
    [{genres: ['Drama']}, 'genres'],
    [{tags: ['Isekai']}, 'tags'],
    [{studios: ['Bones']}, 'studios'],
    [{sources: ['Original']}, 'sources'],
    [{seasons: ['Summer']}, 'seasons'],
  ];
  for (const [filters, reason] of cases) assert.equal(packRejectReason(entry, filters), reason);
  assert.equal(packRejectReason(entry, {yearMin: 2000, yearMax: 2009, studios: ['Madhouse']}), null);
});

test('pack catalogues omit anime and character suggestions from outside the configured filters', () => {
  for (const {filters} of packs) {
    const filtered = themedEntries(entries, filters);
    const accepted = catalogIndex(filtered);
    const all = catalogIndex(entries);
    const outsider = entries.find(
      (entry) =>
        packRejectReason(entry, filters) && !accepted.matchingTitles(entry.title).length && entry.characters.length,
    );
    const character = outsider.characters.find(
      (c) => !filtered.some((entry) => entry.characters.some((candidate) => candidate.name === c.name)),
    );
    assert.ok(outsider && character);
    assert.ok(all.matchingTitles(outsider.title).length);
    assert.equal(accepted.matchingTitles(outsider.title).length, 0);
    assert.ok(!accepted.suggest(outsider.title).some((item) => item.title === outsider.title));
    assert.ok(!accepted.suggest(character.name, 'character').some((item) => item.title === character.name));
  }
});

test('Anidle groups hits before related values and hides misses plus excess known tags', () => {
  const tags = [
    ['O', 'miss'],
    ['Z', 'hit'],
    ['A', 'near'],
    ['B', 'hit'],
    ['M', 'miss'],
    ['C', 'near'],
    ['D', 'near'],
  ];
  assert.deepEqual(groupAnidleTags(tags), {
    visible: [
      ['B', 'hit'],
      ['Z', 'hit'],
      ['A', 'near'],
      ['C', 'near'],
      ['D', 'near'],
    ],
    hidden: [
      ['M', 'miss'],
      ['O', 'miss'],
    ],
  });
  assert.deepEqual(groupAnidleTags(tags, {limit: 4}), {
    visible: [
      ['B', 'hit'],
      ['Z', 'hit'],
      ['A', 'near'],
      ['C', 'near'],
    ],
    hidden: [
      ['D', 'near'],
      ['M', 'miss'],
      ['O', 'miss'],
    ],
  });
});

test('seasonal packs list their entries by id and still deal full sessions', async () => {
  const {seasonEntries, seasonPack, seasonOf, MIN_ENTRIES} = await import('../scripts/seasonal_pack.mjs');
  assert.deepEqual(seasonOf(new Date('2026-12-11T00:00:00Z')), {season: 'FALL', year: 2026});
  assert.deepEqual(seasonOf(new Date('2027-01-02T00:00:00Z')), {season: 'WINTER', year: 2027});
  const pool = [
    {id: 'al-1', anilistId: 1},
    {id: 'al-2', anilistId: 2, anilistIds: [2, 99]},
  ];
  assert.deepEqual(seasonEntries(pool, [99]), ['al-2'], 'a new season of a merged show counts');
  const pack = seasonPack({season: 'FALL', year: 2026}, ['al-2']);
  assert.equal(pack.id, 'season-2026-fall');
  assert.equal(packRejectReason(pool[0], pack.filters), 'ids');
  assert.equal(packRejectReason(pool[1], pack.filters), null);
  for (const seasonal of packs.filter((p) => p.seasonal))
    assert.ok(themedEntries(entries, seasonal.filters).length >= MIN_ENTRIES, seasonal.id);
});
