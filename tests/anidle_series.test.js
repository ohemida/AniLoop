import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {animeIndex, canonicalAnimeId, compareAnime, createSession, sameSeries} from '../core.js';
import {answerRoom} from '../cloud/engine.js';
import {CloudService} from '../cloud/service.js';
import {catalogIndex} from '../catalog.js';
import {unpackLite} from '../assets/pool-lite.js';
import {seriesKeys} from '../scripts/series_pool.mjs';

const pack = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url)));
const lite = unpackLite(JSON.parse(readFileSync(new URL('../data/pool-lite.json', import.meta.url))));
const byTitle = (t) => pack.anime.find((a) => a.title === t);

test('series groups span an unavailable season, ignore character links and respect explicit splits', () => {
  const entry = (id, relationType, to) => ({
    id,
    relations: {edges: [{relationType, node: {type: 'ANIME', id: to}}]},
  });
  const media = [entry(1, 'SEQUEL', 3), entry(2, 'PREQUEL', 3), entry(4, 'CHARACTER', 3)];
  const keys = seriesKeys(media);
  assert.equal(keys.get(1), keys.get(2));
  assert.notEqual(keys.get(1), keys.get(4));
  const override = seriesKeys(media, {split: [[1, 2]], merge: [[2, 4]]});
  assert.notEqual(override.get(1), override.get(2));
  assert.equal(override.get(2), override.get(4));
});

test('Quintuplets and KonoSuba retire duplicates while keeping their old clues and answer aliases', () => {
  const index = animeIndex(pack),
    browser = catalogIndex(lite);
  for (const [retired, canonical] of [
    ['al-131520', 'al-103572'],
    ['al-150075', 'al-21202'],
  ]) {
    assert.equal(canonicalAnimeId(pack, retired), canonical);
    assert.equal(lite.redirects[retired], canonical);
    assert.ok(!pack.anime.some(({id}) => id === retired));
    assert.deepEqual(browser.byId.get(retired).screenshots, pack.legacy[retired].screenshots);
    assert.equal(browser.byId.get(retired).canonicalId, canonical);
    assert.ok(sameSeries(index.get(retired), index.get(canonical)));
    const game = {questions: [retired], guesses: [], attempt: 1, hints: [], scores: [], answers: []};
    answerRoom(game, 'anidle', 0, {value: index.get(canonical).title}, pack, false);
    assert.equal(game.scores[0], 10000);
  }
  for (const [id, target] of Object.entries(pack.redirects)) {
    assert.ok(index.has(id) && pack.anime.some((entry) => entry.id === target), id);
    assert.ok(!Object.hasOwn(pack.redirects, target), target);
  }
});

test('a stored Daily still uses its retired title and keeps the original questions', async () => {
  const day = '2026-12-01';
  const session = createSession('daily', day, 'saved', pack.anime, pack.key);
  session.games.anidle.questions[0] = 'al-131520';
  const repo = {getRuntime: async (key) => (key === 'daily-set:' + day ? {value: {session}} : null)};
  const service = new CloudService(repo, pack);
  const result = await service.dailySet(day);
  assert.equal(result.original, true);
  assert.deepEqual(result.session.games, session.games);
});

test('studio and source match regardless of capitalisation and punctuation', () => {
  const a = {year: 2020, studio: 'WHITE FOX', source: 'Light Novel', genres: [], tags: []},
    b = {year: 2016, studio: 'White Fox', source: 'Light novel', genres: [], tags: []};
  const c = compareAnime(a, b);
  assert.equal(c.studio, true);
  assert.equal(c.source, true);
  assert.equal(compareAnime({...a, studio: ''}, {...b, studio: ''}).studio, false);
});

test('the pool uses one spelling per studio and source', () => {
  for (const field of ['studio', 'source']) {
    const seen = new Map();
    for (const a of pack.anime) {
      if (!a[field]) continue;
      const key = a[field].toLowerCase().replace(/[\W_]+/g, '');
      if (seen.has(key)) assert.equal(seen.get(key), a[field], `${field} spelled two ways`);
      else seen.set(key, a[field]);
    }
  }
});

test('seasons and sequels are merged into one entry whose aliases cover every season', () => {
  const holders = (t) => pack.anime.filter((a) => a.aliases.includes(t));
  for (const [season, main] of [
    ['Shingeki no Kyojin Season 2', 'Shingeki no Kyojin'],
    ['Re:Zero kara Hajimeru Isekai Seikatsu 2nd Season', 'Re:Zero kara Hajimeru Isekai Seikatsu'],
    ['One Punch Man 2', 'One Punch Man'],
  ]) {
    const hits = holders(season);
    assert.equal(hits.length, 1, season);
    assert.equal(hits[0].title, main);
    assert.ok(hits[0].seasons > 1);
  }
  // a separate story with a similar name stays separate
  assert.notEqual(holders('Kidou Senshi Gundam 00')[0]?.id, byTitle('Kidou Senshi Gundam')?.id);
  // the browser copy is the same pool
  assert.equal(lite.anime.length, pack.anime.length);
});

test('a later season title is accepted as the correct answer for the merged show', () => {
  const aot = byTitle('Shingeki no Kyojin');
  const g = {questions: [aot.id], guesses: [], attempt: 5, hints: [], scores: [], answers: []};
  answerRoom(g, 'anidle', 0, {value: 'Shingeki no Kyojin Season 2'}, pack, false);
  assert.equal(g.answers[0].correct, true);
  assert.equal(g.scores[0], 9000);
  const other = {questions: [aot.id], guesses: [], attempt: 5, hints: [], scores: [], answers: []};
  answerRoom(other, 'anidle', 0, {value: 'Steins;Gate'}, pack, false);
  assert.equal(other.scores.length, 0);
  assert.equal(other.attempt, 6);
  assert.ok(sameSeries(aot, aot));
});

test('each character belongs to exactly one anime, and films join their show', () => {
  const owners = new Map();
  for (const a of pack.anime)
    for (const c of a.characters) {
      assert.ok(!owners.has(c.id), `${c.name} is in ${owners.get(c.id)} and ${a.title}`);
      owners.set(c.id, a.title);
    }
  const fairyTail = byTitle('FAIRY TAIL');
  assert.ok(fairyTail.characters.some((c) => /Fullbuster/.test(c.name)));
  assert.ok(fairyTail.aliases.some((t) => /Houou no Miko|Phoenix Priestess/i.test(t)));
  assert.ok(!pack.anime.some((a) => /^FAIRY TAIL: (DRAGON CRY|Houou no Miko)$/.test(a.title)));
});
