// Characters voice clue: one per round, costs 1,000, checked on the server and hidden until bought.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {animeIndex, createSession, roundScore, VOICE_CLUE_COST} from '../core.js';
import {allowedClues, dailyAction} from '../cloud/engine.js';
import {maskGame} from '../cloud/mask.js';

const base = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url)));
/** A pool copy where every character has (or, with voices = false, lacks) a voice actor. */
function packWith(voices) {
  const pack = structuredClone(base);
  for (const entry of pack.anime)
    for (const c of entry.characters || []) {
      if (voices) c.voice = 'Voice of ' + c.name;
      else delete c.voice;
    }
  return pack;
}
const sessionFor = (pack) => createSession('daily', '2026-12-11', 'voice-seed', pack.anime, pack.key);
const characterNames = (pack, g) =>
  g.questions[0].map((id, i) => animeIndex(pack).get(id).characters.find((c) => c.id === g.characterRefs[0][i]));

test('the voice clue costs 1,000 of the round and never goes below zero', () => {
  const all = Array.from({length: 4}, () => ({character: true, anime: true}));
  assert.equal(roundScore('character', {characters: all}), 10000);
  assert.equal(roundScore('character', {characters: all, hints: 1}), 10000 - VOICE_CLUE_COST);
  assert.equal(roundScore('character', {characters: [{anime: true}], hints: 1}), 0);
  assert.deepEqual(allowedClues('character'), [1]);
});

test('the server charges the clue once and only offers it when a voice actor exists', () => {
  const pack = packWith(true),
    session = sessionFor(pack),
    g = session.games.character;
  dailyAction(session, 'character', {action: 'hint', number: 1, index: 0}, pack);
  dailyAction(session, 'character', {action: 'hint', number: 1, index: 0}, pack);
  assert.deepEqual(g.hints, [1]);
  assert.throws(() => dailyAction(session, 'character', {action: 'hint', number: 2, index: 0}, pack), /Invalid clue/);
  const entries = characterNames(pack, g).map((c) => ({characterValue: c.name, animeValue: ''}));
  dailyAction(session, 'character', {action: 'answer', index: 0, entries}, pack);
  assert.equal(g.scores[0], 4 * 2000 - VOICE_CLUE_COST);
  assert.deepEqual(g.answers[0].hints, [1]);

  const silent = packWith(false),
    other = sessionFor(silent);
  assert.throws(
    () => dailyAction(other, 'character', {action: 'hint', number: 1, index: 0}, silent),
    /No voice clue for this round/,
  );
});

test('ranked rounds send the voice actors only after the clue is bought', () => {
  const pack = packWith(true),
    session = sessionFor(pack),
    g = session.games.character,
    context = {byId: animeIndex(pack), prefix: 'd', salt: 's', seed: session.seed};
  // Only the active round (placeholder ids ...:character:0:<slot>) carries the clue.
  const current = (media) => Object.entries(media).filter(([id]) => id.includes(':character:0:')).map(([, m]) => m.characters[0]);
  const before = current(maskGame(g, 'character', context).media);
  assert.equal(before.length, 4);
  assert.ok(before.every((c) => c.hasVoice && c.voice === ''));
  dailyAction(session, 'character', {action: 'hint', number: 1, index: 0}, pack);
  const after = current(maskGame(g, 'character', context).media).map((c) => c.voice);
  assert.deepEqual(
    after,
    characterNames(pack, g).map((c) => c.voice),
  );
});
