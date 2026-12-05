import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CATEGORIES, commitRound, continueCategory, createSession, roundScore} from '../core.js';
import {createZoomSession, zoomPoint, zoomScale} from '../assets/zoom.js';
import {readRoute} from '../assets/navigation.js';
import {shareResult} from '../assets/share.js';

const pool = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url))).anime;

test('Zoom picks three stable difficulty tiers and avoids recent stills when possible', () => {
  const entries = ['Easy', 'Medium', 'Hard'].map((level, index) => ({
    id: 'anime-' + index,
    difficulty: {screenshot: level},
    screenshots: ['seen-' + index, 'unseen-' + index],
  }));
  const recent = entries.map((entry) => entry.screenshots[0]);
  const generate = () => createZoomSession(1, 'seed', entries, 'pack', {recent}).games.zoom;
  const game = generate();
  assert.deepEqual(game, generate());
  assert.deepEqual(game.levels, ['Easy', 'Medium', 'Hard']);
  assert.deepEqual(game.frames, [[1], [1], [1]]);
  const point = zoomPoint('seed', 0);
  assert.deepEqual(point, zoomPoint('seed', 0));
  assert.ok(point.every((value) => value >= 20 && value <= 80));
  assert.deepEqual(
    [0, 1, 2, 3].map((clues) => zoomScale(clues)),
    [4, 2.5, 1.5, 1],
  );
  assert.equal(zoomScale(0, true), 1);
});

test('Zoom is playable, shareable and excluded from the five-category Daily and Infinity', () => {
  const loop = createZoomSession(1, 'zoom', pool, 'pack');
  for (const [index, hints] of [0, 1, 3].entries()) {
    const points = roundScore('zoom', {correct: true, hints});
    commitRound(loop, 'zoom', points, {correct: true, hints: Array(hints).fill(1)});
    if (index < 2) assert.equal(continueCategory(loop, 'zoom'), true);
  }
  assert.deepEqual(loop.games.zoom.scores, [10000, 7500, 2500]);
  assert.match(shareResult(loop).text, /Zoom 🟩🟨🟨/);
  assert.equal(readRoute('#game/zoom?mode=daily').mode, 'daily');
  assert.equal(readRoute('#game/zoom?mode=infinity').mode, 'infinity');
  assert.equal(readRoute('#game/zoom?mode=loop').mode, 'loop');
  assert.equal(readRoute('#game/zoom').mode, 'loop');
  for (const mode of ['daily', 'infinity']) {
    const game = createSession(mode, 1, 'seed', pool);
    assert.deepEqual(
      Object.keys(game.games),
      CATEGORIES.map(({id}) => id),
    );
  }
});
