import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {splitPool} from '../scripts/split_pool.mjs';
import {packLite, unpackLite} from '../assets/pool-lite.js';
import {CATEGORIES, eligible} from '../core.js';

const read = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url)));

test('the browser pool is regenerated from data/pool.json (run node scripts/split_pool.mjs)', () => {
  const {lite, synopses} = splitPool(read('pool.json'));
  assert.equal(JSON.stringify(read('pool-lite.json')), JSON.stringify(lite));
  assert.deepEqual(read('synopsis.json'), synopses);
});

test('the lite pool keeps every category eligibility identical to the full pool', () => {
  const full = read('pool.json'),
    lite = unpackLite(read('pool-lite.json'));
  for (const {id} of CATEGORIES)
    assert.deepEqual(
      lite.anime.filter((a) => eligible(a, id)).map((a) => a.id),
      full.anime.filter((a) => eligible(a, id)).map((a) => a.id),
      id,
    );
});

test('the compact browser pool unpacks to exactly the uncompressed lite pool', () => {
  const full = read('pool.json');
  const {lite} = splitPool(full);
  assert.equal(lite.compact, 1);
  const plain = JSON.parse(JSON.stringify({...full, lite: true}));
  for (const entry of [...plain.anime, ...Object.values(plain.legacy || {})]) {
    if (typeof entry.synopsis === 'string' && entry.synopsis) entry.hasSynopsis = true;
    for (const key of ['synopsis', 'malLink', 'cmsId']) delete entry[key];
  }
  assert.deepEqual(unpackLite(lite), plain);
  assert.deepEqual(unpackLite(packLite(plain)), plain);
  assert.ok(JSON.stringify(lite).length < JSON.stringify(plain).length * 0.8, 'at least 20% smaller');
  assert.throws(() => packLite({anime: [{id: 'x', title: '~1 tricky'}]}), /may not start/);
});

test('the Edge Function pool (data/pool-server.json) unpacks to exactly data/pool.json', () => {
  assert.deepEqual(unpackLite(read('pool-server.json')), read('pool.json'));
});

test('no scene image belongs to two different anime (a correct answer would score zero)', () => {
  const owner = new Map();
  for (const entry of read('pool.json').anime)
    for (const still of entry.screenshots || []) {
      assert.ok(!owner.has(still) || owner.get(still) === entry.id, `${still}: ${owner.get(still)} and ${entry.id}`);
      owner.set(still, entry.id);
    }
});
