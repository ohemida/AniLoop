import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {animeIndex, compareAnime, createSession, sessionMax} from '../core.js';
import {addZoomGame, zoomPoint} from '../assets/zoom.js';
import {maskGame, maskSession} from '../cloud/mask.js';
import {
  MEDIA_KEY,
  mediaResponse,
  openMedia,
  sealMedia,
  sealMediaLinks,
  upstreamFor,
  upstreamUrl,
} from '../cloud/media.js';

const pack = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url)));
const byId = animeIndex(pack);
const context = {byId, prefix: 'daily', salt: 'daily:2026-12-05', seed: '2026-12-05'};
const daily = () => addZoomGame(createSession('daily', '2026-12-05', 'secret-seed', pack.anime, pack.key), pack.anime);
const specOf = (value) => value?.[MEDIA_KEY];

test('new Dailies get a Zoom category worth 30,000, for 130,000 in total', () => {
  const session = daily();
  const zoom = session.games.zoom;
  assert.equal(zoom.questions.length, 3);
  assert.equal(zoom.frames.length, 3);
  assert.equal(sessionMax(session), 130000);
  assert.ok(zoom.questions.every((id) => byId.get(id)?.screenshots?.length));
  assert.equal(addZoomGame(session, pack.anime), session, 'adding twice keeps the first Zoom game');
});

test('unanswered questions are masked; answered ones show their anime', () => {
  const session = daily();
  const real = structuredClone(session.games.screenshot);
  const {game, media} = maskGame(session.games.screenshot, 'screenshot', context);
  assert.deepEqual(
    game.questions,
    [0, 1, 2].map((r) => `masked:daily:screenshot:${r}`),
  );
  const first = media['masked:daily:screenshot:0'];
  assert.equal(first.masked, true);
  assert.equal(first.title, '');
  // Only the first scene of the current question, plus the first scene of the next one for preloading.
  assert.equal(first.screenshots.filter(Boolean).length, 1);
  assert.equal(
    specOf(first.screenshots[real.frames[0][0]]).u,
    byId.get(real.questions[0]).screenshots[real.frames[0][0]],
  );
  assert.equal(media['masked:daily:screenshot:1'].screenshots.filter(Boolean).length, 1);
  assert.equal(media['masked:daily:screenshot:2'].screenshots.filter(Boolean).length, 0);
  // Clues unlock more scenes and the masked title.
  session.games.screenshot.hints = [1, 2, 3];
  const hinted = maskGame(session.games.screenshot, 'screenshot', context).media['masked:daily:screenshot:0'];
  assert.equal(hinted.screenshots.filter(Boolean).length, 3);
  assert.match(hinted.englishTitle, /^\S_*/);
  assert.ok(!hinted.englishTitle.split(/\s+/).some((word) => /[A-Za-z]/.test(word.slice(1))), 'only first letters stay visible');
  // After answering, the real id is back.
  session.games.screenshot.scores = [10000];
  assert.equal(maskGame(session.games.screenshot, 'screenshot', context).game.questions[0], real.questions[0]);
});

test('Zoom sends only the current zoom level, cut on the server', () => {
  const session = daily();
  const game = session.games.zoom;
  const crop = () => {
    const entry = maskGame(game, 'zoom', context).media['masked:daily:zoom:0'];
    assert.equal(entry.zoomCropped, true);
    return specOf(entry.screenshots[game.frames[0][0]]).crop;
  };
  const [x, y] = zoomPoint('2026-12-05', 0);
  assert.deepEqual(crop(), [x, y, 4]);
  game.hints = [1];
  assert.deepEqual(crop(), [x, y, 2.5]);
  game.hints = [1, 2];
  assert.deepEqual(crop(), [x, y, 1.5]);
  game.hints = [1, 2, 3];
  assert.deepEqual(crop(), [x, y, 1], 'the third clue is the paid full scene');
});

test('Anidle gets feedback rows from the server instead of the target', () => {
  const session = daily();
  const game = session.games.anidle;
  const target = byId.get(game.questions[0]);
  const guesses = pack.anime.filter((a) => a.id !== target.id).slice(0, 2);
  game.guesses = guesses.map((a, i) => ({id: a.id, attempt: i + 1}));
  game.attempt = 3;
  let entry = maskGame(game, 'anidle', context).media['masked:daily:anidle:0'];
  assert.deepEqual(entry.feedback[guesses[0].id], compareAnime(guesses[0], target));
  assert.deepEqual(compareAnime(guesses[1], entry), compareAnime(guesses[1], target));
  assert.equal(entry.cover, null);
  assert.equal(entry.synopsis, '');
  assert.equal(entry.year, undefined);
  game.attempt = 22;
  entry = maskGame(game, 'anidle', context).media['masked:daily:anidle:0'];
  assert.equal(specOf(entry.cover).blur > 0, true);
  assert.ok(entry.synopsis.length > 0);
});

test('character questions hide names and character ids', () => {
  const session = daily();
  const {game, media} = maskGame(session.games.character, 'character', context);
  assert.ok(game.characterRefs[0].every((ref) => ref.startsWith('masked:')));
  const slot = media[game.questions[0][0]];
  assert.equal(slot.characters[0].name, '');
  assert.equal(slot.characters[0].id, game.characterRefs[0][0]);
  assert.ok(specOf(slot.characters[0].image).u.startsWith('https://s4.anilist.co/'));
});

test('a masked session never contains an unanswered answer id', () => {
  const session = daily();
  const {session: masked, media} = maskSession(session, context);
  const text = JSON.stringify({masked, media});
  for (const game of Object.values(session.games))
    for (const id of game.questions.flat()) assert.ok(!text.includes(`"${id}"`), id + ' leaked');
});

test('sealed media links hide the source and cannot be forged', async () => {
  const spec = {u: 'https://image.tmdb.org/t/p/w1280/abc.jpg', s: 'daily:x', crop: [50, 50, 2]};
  const token = await sealMedia('secret', spec);
  assert.equal(token, await sealMedia('secret', spec), 'stable for caching');
  assert.ok(!token.includes('tmdb') && !Buffer.from(token, 'base64url').toString('latin1').includes('tmdb'));
  assert.deepEqual(await openMedia('secret', token), spec);
  assert.equal(await openMedia('other-secret', token), null);
  assert.equal(await openMedia('secret', token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA')), null);
  const evil = await sealMedia('secret', {u: 'https://example.com/x.png'});
  assert.equal(await openMedia('secret', evil), null, 'only quiz image hosts');
  const linked = await sealMediaLinks('secret', {a: [{[MEDIA_KEY]: spec}], b: 'plain'});
  assert.equal(linked.a[0], '/media/' + token);
  assert.equal(linked.b, 'plain');
});

test('zoom crops match the CSS zoom window', () => {
  const url = new URL(upstreamUrl({u: 'https://image.tmdb.org/t/p/w1280/abc.jpg', crop: [50, 25, 2]}));
  assert.equal(url.searchParams.get('url'), 'https://image.tmdb.org/t/p/original/abc.jpg');
  assert.deepEqual(
    ['w', 'h', 'cx', 'cy', 'cw', 'ch'].map((key) => url.searchParams.get(key)),
    ['1920', '1080', '480', '135', '960', '540'],
  );
  const blurred = new URL(upstreamUrl({u: 'https://s4.anilist.co/c.png', w: 200, blur: 12}));
  assert.equal(blurred.searchParams.get('blur'), '12');
});

test('the media endpoint streams only the processed image', async () => {
  const token = await sealMedia('secret', {u: 'https://s4.anilist.co/c.png', w: 200, blur: 12});
  let requested = '';
  const fetcher = async (url) => {
    requested = url;
    return new Response(new Uint8Array([1, 2, 3]), {headers: {'Content-Type': 'image/webp'}});
  };
  const response = await mediaResponse('secret', token, fetcher, {publicUrl: 'https://fn.example/aniloop'});
  assert.equal(response.status, 200);
  // wsrv.nl refuses AniList, so it gets a server-only raw link to this function to blur.
  const via = new URL(requested);
  assert.equal(via.origin, 'https://wsrv.nl');
  assert.equal(via.searchParams.get('blur'), '12');
  const raw = via.searchParams.get('url').match(/^https:\/\/fn\.example\/aniloop\/media\/(.+)$/)[1];
  assert.deepEqual(await openMedia('secret', raw), {u: 'https://s4.anilist.co/c.png', raw: true});
  assert.equal(await upstreamFor(await openMedia('secret', raw), {secret: 'secret'}), 'https://s4.anilist.co/c.png');
  assert.equal(await upstreamFor({u: 'https://s4.anilist.co/c.png', w: 360}), 'https://s4.anilist.co/c.png');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3]);
  assert.equal((await mediaResponse('secret', 'not-a-token', fetcher)).status, 404);
});
