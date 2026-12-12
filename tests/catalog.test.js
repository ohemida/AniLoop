import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogIndex} from '../catalog.js';
const entries = [
  {
    id: 'a',
    title: 'Shingeki no Kyojin',
    alternativeTitle: 'Attack on Titan',
    aliases: ['AoT'],
    characters: [{name: 'Eren', aliases: ['Eren Yeager'], id: 'eren', difficulty: 'Easy'}],
    screenshots: [],
    difficulty: {},
  },
  {id: 'b', title: 'Titan Story', aliases: [], characters: [], screenshots: [], difficulty: {}},
];
test('Catalog indexes are reused per pack and isolated between packs', () => {
  assert.equal(catalogIndex(entries), catalogIndex(entries));
  assert.notEqual(catalogIndex(entries), catalogIndex([...entries]));
  assert.equal(catalogIndex(entries).byId.get('a'), entries[0]);
});
test('Autocomplete accepts aliases, prioritizes prefixes, and hides character origin', () => {
  const index = catalogIndex(entries);
  assert.equal(index.suggest('AoT')[0].title, 'Attack on Titan');
  assert.equal(index.suggest('Titan')[0].title, 'Titan Story');
  assert.equal(index.suggest('Eren', 'character')[0].subtitle, '');
  assert.equal(index.suggest('Eren', 'character')[0].title, 'Eren');
  assert.deepEqual(index.suggest(''), []);
});
test('suggestions can hide titles that were already guessed', () => {
  const index = catalogIndex(entries);
  const titles = (hide) => index.suggest('Titan', 'anime', 7, hide).map((r) => r.title);
  assert.ok(titles().includes('Attack on Titan'));
  assert.ok(!titles((r) => r.id === 'a').includes('Attack on Titan'));
  assert.ok(titles((r) => r.id === 'a').includes('Titan Story'));
});
test('Library search finds English, Japanese, aliases and characters', () => {
  const index = catalogIndex(entries);
  for (const text of ['Attack on Titan', 'Shingeki', 'AoT', 'Eren']) assert.equal(index.search(text)[0].id, 'a');
  assert.equal(index.search('unknown').length, 0);
});

test('suggestions fill empty slots with typoes after exact and partial matches', () => {
  const catalogue = catalogIndex([...entries, {id: 'c', title: 'Titna', aliases: [], characters: [], screenshots: []}]);
  assert.equal(catalogue.suggest('Atatck on Titan')[0].title, 'Attack on Titan');
  assert.equal(catalogue.suggest('Titna', 'anime', 1)[0].title, 'Titna');
  assert.deepEqual(catalogue.suggest('Ttna'), []);
});
