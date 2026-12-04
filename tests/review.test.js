import test from 'node:test';
import assert from 'node:assert/strict';
import {addMisses, dueReviews, missedAnime, reviewAnswer, reviewKey} from '../assets/review.js';

const day = 86_400_000;

test('reviewing a miss advances to three days, seven days and graduation, or resets to tomorrow', () => {
  const item = {id: 'anime', category: 'opening'};
  const key = reviewKey(item);
  const initial = addMisses([], [item], 0);
  assert.deepEqual(dueReviews(initial, day - 1), []);
  assert.equal(dueReviews(initial, day).length, 1);
  const threeDays = reviewAnswer(initial, key, true, day);
  assert.equal(threeDays[0].due, 4 * day);
  const sevenDays = reviewAnswer(threeDays, key, true, 4 * day);
  assert.equal(sevenDays[0].due, 11 * day);
  assert.deepEqual(reviewAnswer(sevenDays, key, true, 11 * day), []);
  assert.equal(reviewAnswer(sevenDays, key, false, 11 * day)[0].due, 12 * day);
});

test('review history deduplicates by anime and category and keeps the newest 200 items', () => {
  const misses = Array.from({length: 205}, (_, index) => ({id: String(index), category: 'screenshot'}));
  const items = addMisses([], misses, 0);
  assert.equal(items.length, 200);
  assert.equal(items[0].id, '5');
  const next = addMisses(
    items,
    [
      {id: '5', category: 'screenshot'},
      {id: '5', category: 'ending'},
    ],
    day,
  );
  assert.equal(next.filter(({id}) => id === '5').length, 2);
  assert.equal(next.at(-2).due, 2 * day);
  assert.deepEqual(missedAnime({questions: ['x'], answers: [{correct: false}], scores: [0], index: 0}, 'zoom'), [
    {id: 'x', category: 'zoom'},
  ]);
});
