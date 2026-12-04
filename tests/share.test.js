import test from 'node:test';
import assert from 'node:assert/strict';
import {renderShareImage, shareResult} from '../assets/share.js';

test('daily share includes results, guesses, number and streak without exposing answers', () => {
  const session = {
    mode: 'daily',
    games: {
      screenshot: {
        questions: ['secret one', 'secret two', 'secret three'],
        scores: [10000, 7500, 0],
        answers: [{value: 'secret answer', correct: true}, {correct: true, hints: [1]}, {correct: false}],
      },
      character: {
        scores: [10000, 8000, 500],
        answers: [
          {entries: Array.from({length: 4}, () => ({character: true, name: 'secret character'}))},
          {entries: Array.from({length: 4}, () => ({character: true}))},
          {entries: [{character: false}]},
        ],
      },
      anidle: {scores: [10000], guesses: [{id: 'secret guess'}], answers: [{attempt: 1, correct: true}]},
      opening: {scores: []},
      ending: {scores: []},
    },
  };
  const result = shareResult(session, {day: '2026-12-03', streak: 12, averageAnidle: 9.4});
  assert.match(result.copy, /Daily #3/);
  assert.match(result.copy, /Screenshots 🟩🟨⬛/);
  assert.match(result.copy, /Characters 🟩🟩⬛/);
  assert.match(result.copy, /Anidle 🟩 1\/22 guesses/);
  assert.match(result.copy, /Anidle 1 guesses \(avg 9\.4\)/);
  assert.match(result.copy, /46000\/100000 points/);
  assert.match(result.copy, /Daily streak 12/);
  assert.match(result.copy, /https:\/\/ohemida\.github\.io\/AniLoop\/$/);
  assert.doesNotMatch(result.copy, /secret/);
});

test('download image draws the equipped name, title and Galaxy stars', async () => {
  const labels = [];
  const noop = () => {};
  const ctx = {
    fillRect: noop,
    beginPath: noop,
    roundRect: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    createLinearGradient: () => ({addColorStop: noop}),
    fillText: (text) => labels.push(text),
  };
  const prior = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ctx,
      toBlob: (callback, type) => {
        assert.equal(type, 'image/png');
        callback(new Blob(['test'], {type}));
      },
    }),
  };
  try {
    const result = await renderShareImage(
      {
        title: 'AniLoop Daily #3',
        rows: [{name: 'Anidle', blocks: ['correct'], guesses: 1}],
        points: '10,000/100,000 points',
        url: 'https://ohemida.github.io/AniLoop/',
      },
      {frame: 'galaxy', title: 'title-legend', nameStyle: 'name-aurora'},
      'Player',
    );
    assert.equal(result.type, 'image/png');
    assert.ok(['Player', 'Loop Legend', '✦', '✧', '1/22 guesses'].every((label) => labels.includes(label)));
  } finally {
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
  }
});
