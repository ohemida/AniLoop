import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {packs, themedEntries} from '../assets/themed-packs.js';
import {CATEGORIES, practiceCategories} from '../core.js';
import {Challenges, HARDCORE_TIME} from '../cloud/challenges.js';

const pack = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url)));

test('configured packs are curated subsets that can fill all categories', () => {
  for (const mode of packs) {
    const entries = themedEntries(pack.anime, mode.filters);
    assert.ok(entries.length > 10 && entries.length < pack.anime.length, mode.name);
    assert.equal(practiceCategories(entries).length, CATEGORIES.length, mode.name);
  }
  assert.deepEqual(themedEntries([{season: 'WINTER'}, {season: 'FALL'}], {seasons: ['winter']}), [{season: 'WINTER'}]);
});

test('Hardcore rejects clues and auto-submits an expired run once to its own ranking', async () => {
  const values = new Map();
  const repo = {transaction: () => ({
    get: async (key) => structuredClone(values.get(key)),
    put: async (key, value) => values.set(key, structuredClone(value)),
    remove: async (key) => values.delete(key),
    commit: async () => true,
  })};
  let now = 100000;
  const challenges = new Challenges(repo, pack, () => now);
  const started = (await challenges.play('owner', {action: 'start', mode: 'hardcore'})).run;
  assert.equal(started.deadline, now + HARDCORE_TIME);
  assert.equal(started.game.levels[0], 'Hard');
  await assert.rejects(challenges.play('owner', {
    action: 'hint', seed: started.seed, step: 0, attempt: 1, number: 1,
  }), /no clues/);
  now += 5 * HARDCORE_TIME;
  assert.equal((await challenges.play('owner')).run.finished, true);
  await challenges.play('owner');
  assert.deepEqual(values.get('challenge-score:hardcore:owner'), {mode: 'hardcore', score: 0, rounds: 1});
});
