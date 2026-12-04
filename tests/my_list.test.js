import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fetchAniList, matchAniListIds} from '../cloud/my-list.js';
import {createSession, practiceCategories} from '../core.js';

const pool = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url))).anime;

test('a later season and its original match only one pool title', () => {
  assert.deepEqual(matchAniListIds(pool, [20958, 16498, 1535, -1]), ['al-16498', 'al-1535']);
  assert.deepEqual(matchAniListIds(pool, [20958]), ['al-16498']);
});

test('public import asks only for watching and completed media IDs across pages', async () => {
  const medias = await fetchAniList('PublicName', async (url, init) => {
    assert.equal(url, 'https://graphql.anilist.co');
    assert.equal(init.headers.Authorization, undefined);
    const {variables, query} = JSON.parse(init.body);
    assert.equal(variables.name, 'PublicName');
    assert.match(query, /\[CURRENT, COMPLETED\]/);
    return Response.json({
      data: {
        MediaListCollection: {
          hasNextChunk: variables.chunk === 1,
          lists: [{entries: [{mediaId: variables.chunk}, {mediaId: 99}]}],
        },
      },
    });
  });
  assert.deepEqual([...medias], [1, 99, 2]);
  await assert.rejects(() => fetchAniList('Private', async () => Response.json({}, {status: 404})), /public/);
});

test('practice relaxes unavailable difficulties without drawing outside the selected pool', () => {
  const entries = pool.filter((anime) => anime.difficulty.screenshot === 'Easy').slice(0, 40);
  assert.equal(practiceCategories(entries).length, 5);
  const session = createSession('infinity', 1, 'easy-only', entries, 'my-list:sample', null, true);
  assert.deepEqual(session.games.screenshot.levels, ['Easy', 'Easy', 'Easy']);
  assert.equal(new Set(session.games.screenshot.questions).size, 3);
  assert.ok(
    Object.values(session.games)
      .flatMap((game) => game.questions.flat())
      .every((id) => entries.some((entry) => entry.id === id)),
  );
  const withoutThemes = entries.map((entry) => ({...entry, opening: null, ending: null}));
  const single = createSession('loop', 1, 'no-themes', withoutThemes, 'my-list:sample', null, true);
  assert.equal(single.games.opening.unavailable, true);
  assert.equal(single.games.screenshot.questions.length, 3);
});
