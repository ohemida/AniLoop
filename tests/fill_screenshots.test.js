import test from 'node:test';
import assert from 'node:assert/strict';

test('non-Japanese TMDB matches need the same year (±1); Japanese ones may drift a little', async () => {
  process.env.TMDB_API_KEY ||= 'test';
  const {acceptable, spread} = await import('../scripts/fill_screenshots.mjs');
  assert.ok(acceptable({original_language: 'en', first_air_date: '2023-11-17'}, 2023));
  assert.ok(!acceptable({original_language: 'en', first_air_date: '2010-01-01'}, 2023), 'a same-name western show');
  assert.ok(!acceptable({original_language: 'en', first_air_date: '2023-01-01'}, null), 'no year, no guess');
  assert.ok(acceptable({original_language: 'ja', release_date: '2021-03-01'}, 2020));
  assert.deepEqual(spread([1, 2, 3]), [1, 2, 3]);
  assert.equal(new Set(spread([...Array(24).keys()])).size, 6);
});
