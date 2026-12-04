import test from 'node:test';
import assert from 'node:assert/strict';
import {readRoute, routeHash} from '../assets/navigation.js';
test('top-level views, category and mode survive URL round trips', () => {
  for (const view of [
    'home',
    'library',
    'stats',
    'leaderboard',
    'friends',
    'rooms',
    'room',
    'rewards',
    'account',
    'bug-report',
    'privacy',
    'cookies',
    'terms',
    'legal',
    'help',
  ])
    for (const mode of ['daily', 'infinity'])
      assert.deepEqual(readRoute(routeHash({view, mode})), {view, selected: null, mode});
  for (const selected of ['screenshot', 'character', 'opening', 'ending', 'anidle'])
    assert.deepEqual(readRoute(routeHash({view: 'game', selected, mode: 'daily'})), {
      view: 'game',
      selected,
      mode: 'daily',
    });
});
test('old policy hashes work and unknown routes/categories cannot enter a broken view', () => {
  assert.deepEqual(readRoute('#privacy', 'daily'), {view: 'privacy', selected: null, mode: 'daily'});
  for (const hash of ['#unknown', '#game/unknown', '#game', '#javascript:alert(1)'])
    assert.equal(readRoute(hash).view, 'home');
  assert.equal(readRoute('#game/opening?mode=invalid', 'daily').mode, 'daily');
});
test('category loop mode survives URL round trips', () => {
  for (const selected of ['screenshot', 'character', 'opening', 'ending', 'anidle'])
    assert.deepEqual(readRoute(routeHash({view: 'game', selected, mode: 'loop'})), {
      view: 'game',
      selected,
      mode: 'loop',
    });
  assert.deepEqual(readRoute(routeHash({view: 'home', mode: 'loop'})), {view: 'home', selected: null, mode: 'loop'});
  assert.equal(readRoute('#home', 'loop').mode, 'loop');
});

test('shop sub-pages have their own URLs and old appearance links still open the shop', () => {
  for (const tab of ['frames', 'names', 'banners', 'themes']) {
    const hash = routeHash({view: 'appearance', tab, mode: 'infinity'});
    assert.equal(hash, '#shop/' + tab + '?mode=infinity');
    assert.deepEqual(readRoute(hash), {view: 'appearance', selected: null, mode: 'infinity', tab});
  }
  assert.equal(readRoute('#appearance').tab, 'frames');
  assert.equal(readRoute('#shop/unknown').tab, 'frames');
  assert.equal(routeHash({view: 'appearance', mode: 'daily'}), '#shop/frames?mode=daily');
});

test('archive page and archive play mode survive URL round trips', () => {
  assert.deepEqual(readRoute(routeHash({view: 'archive', mode: 'infinity'})), {
    view: 'archive',
    selected: null,
    mode: 'infinity',
  });
  assert.deepEqual(readRoute(routeHash({view: 'home', mode: 'archive'})), {
    view: 'home',
    selected: null,
    mode: 'archive',
  });
  assert.deepEqual(readRoute(routeHash({view: 'game', selected: 'anidle', mode: 'archive'})), {
    view: 'game',
    selected: 'anidle',
    mode: 'archive',
  });
});
