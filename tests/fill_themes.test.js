import test from 'node:test';
import assert from 'node:assert/strict';
import {pickTheme, themeClip} from '../scripts/fill_themes.mjs';

const entry = (flags, link) => ({...flags, videos: {nodes: [{link: link + '.webm', nc: false, audio: {link: link + '.ogg'}}]}});
const theme = (type, sequence, entries) => ({type, sequence, song: {title: {romaji: 'Song ' + sequence}}, animethemeentries: entries});

test('a safe video wins; NSFW or spoiler themes contribute only their audio', () => {
  const themes = [
    theme('OP', 1, [entry({nsfw: true}, 'op1')]),
    theme('OP', 2, [entry({}, 'op2')]),
    theme('ED', 1, [entry({spoiler: true}, 'ed1')]),
  ];
  assert.deepEqual(pickTheme(themes, 'OP'), {song: 'Song 2', artist: '', video: 'op2.webm', audio: 'op2.ogg'});
  const ending = pickTheme(themes, 'ED');
  assert.deepEqual(ending, {song: 'Song 1', artist: '', video: null, audio: 'ed1.ogg', audioOnly: true});
  const clip = themeClip(ending, 'ED', 'Hard');
  assert.equal(clip.video, null, 'the flagged video is never used');
  assert.equal(clip.audioOnly, true);
  assert.equal(pickTheme([], 'OP'), null);
});
