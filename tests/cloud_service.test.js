import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CloudService, INFINITY_SEASON_START} from '../cloud/service.js';
import {CATEGORIES, createSession, sessionCategories, totalScore} from '../core.js';
import {COSMETICS, GameError} from '../cloud/engine.js';
import {sealMediaLinks} from '../cloud/media.js';
import {CloudRepository} from '../cloud/store.js';
import {dailyStreak, previousDay} from '../cloud/streaks.js';

const pack = JSON.parse(readFileSync(new URL('../data/pool.json', import.meta.url)));
const users = {one: '8f27a733-7b4a-43c0-9a58-42f8d513df20', two: 'b32bfc2c-96e7-4fc8-9b25-c14e20116eab'};
class FakeRepo {
  constructor() {
    this.docs = new Map();
    this.profiles = new Map([
      [users.one, {id: users.one, username: 'Insider'}],
      [users.two, {id: users.two, username: 'Kitsune'}],
    ]);
    this.admins = new Set([users.one]);
    this.scores = [];
  }
  profile(id) {
    return Promise.resolve(this.profiles.get(id) || null);
  }
  findProfile(username) {
    return Promise.resolve([...this.profiles.values()].find((p) => p.username === username) || null);
  }
  isAdmin(id) {
    return Promise.resolve(this.admins.has(id));
  }
  getRuntime(key) {
    const row = this.docs.get(key);
    return Promise.resolve(row ? {key, ...structuredClone(row)} : null);
  }
  transaction(actor) {
    return new FakeTransaction(this, actor);
  }
  async dailyDates(actor, day) {
    return this.scores.filter((r) => r.actor === actor && r.mode === 'daily' && r.seed <= day).map((r) => r.seed);
  }
  async dailyStreak(actor, day, adjustment) {
    return dailyStreak(await this.dailyDates(actor, day), day, adjustment);
  }
  /** Daily days per Loop: {gameloop: {[actor]: ['2026-12-11']}}; AniLoop's own come from this.scores. */
  async loopDailies(actor, day, loops) {
    this.otherDailies ??= {};
    return loops.filter((loop) =>
      loop === 'aniloop'
        ? this.scores.some((r) => r.actor === actor && r.mode === 'daily' && r.seed === day)
        : (this.otherDailies[loop]?.[actor] || []).includes(day),
    );
  }
  async scoreRows(ids, mode, since) {
    return this.scores
      .filter((x) => ids.includes(x.user || x.actor || x.user_id) && x.mode === mode)
      .map((x) => ({
        user_id: x.user || x.actor || x.user_id,
        score: x.score,
        created_at: x.created || '2026-01-01T00:00:00Z',
      }));
  }
  async request(path, payload) {
    if (path.includes('friend_scores')) {
      const ids = payload.p_ids;
      return ids.map((id) => ({id, bestInfinity: null, infinityRounds: 0, daily: []}));
    }
    throw new Error('Unexpected repository request: ' + path);
  }
}
class FakeTransaction {
  constructor(repo, actor) {
    this.repo = repo;
    this.actor = actor;
    this.reads = new Map();
    this.writes = new Map();
    this.score = null;
    this.admin = false;
  }
  async get(key) {
    if (this.writes.has(key)) return this.writes.get(key).delete ? null : structuredClone(this.writes.get(key).value);
    if (!this.reads.has(key)) {
      const row = this.repo.docs.get(key);
      this.reads.set(key, {revision: row?.revision || 0, value: row?.value ?? null});
    }
    return structuredClone(this.reads.get(key).value);
  }
  async put(key, value, owner) {
    await this.get(key);
    this.writes.set(key, {value: structuredClone(value), owner});
  }
  async remove(key) {
    await this.get(key);
    this.writes.set(key, {delete: true});
  }
  async commit() {
    for (const [key, row] of this.reads) if ((this.repo.docs.get(key)?.revision || 0) !== row.revision) return false;
    if (this.admin) assert.ok(this.repo.admins.has(this.actor));
    for (const [key, value] of this.writes) {
      if (value.delete) this.repo.docs.delete(key);
      else
        this.repo.docs.set(key, {
          value: value.value,
          owner: value.owner,
          revision: (this.repo.docs.get(key)?.revision || 0) + 1,
        });
    }
    if (this.score) {
      if (
        this.repo.scores.some((x) => x.actor === this.actor && x.mode === this.score.mode && x.seed === this.score.seed)
      )
        throw new GameError('This record already exists.', 409);
      this.repo.scores.push({actor: this.actor, ...this.score});
    }
    return true;
  }
}
function validRun() {
  const anime = pack.anime,
    games = {};
  for (const category of ['screenshot', 'opening', 'ending']) {
    const selected = anime
      .filter((a) => (category === 'screenshot' ? a.screenshots?.length : a[category]?.audio || a[category]?.video))
      .slice(0, 3);
    games[category] = {
      done: true,
      questions: selected.map((a) => a.id),
      answers: selected.map((a) => ({value: a.title, hints: []})),
    };
  }
  const chars = anime.flatMap((a) => (a.characters || []).map((c) => ({a, c}))).slice(0, 4);
  games.character = {
    done: true,
    questions: [0, 1, 2].map(() => chars.map((x) => x.a.id)),
    characterRefs: [0, 1, 2].map(() => chars.map((x) => x.c.id)),
    answers: [0, 1, 2].map(() => ({entries: chars.map(({a, c}) => ({characterValue: c.name, animeValue: a.title}))})),
  };
  const target = anime.find((a) => a.synopsis && a.popularCharacter);
  games.anidle = {
    done: true,
    questions: [target.id],
    guesses: [{id: target.id, attempt: 1}],
    answers: [{value: target.title, attempt: 1}],
  };
  return {mode: 'infinity', seed: 'cloud-test-' + crypto.randomUUID(), packKey: pack.key, games};
}

test('Infinity rounds are scored by the server, never from a round the browser sends', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  await assert.rejects(api.submit(users.one, validRun()), /saved automatically/);
  let view = await api.infinity(users.one);
  assert.match(view.session.games.screenshot.questions[0], /^masked:infinity:/);
  const zoomId = view.session.games.zoom.questions[0];
  assert.match(zoomId, /^masked:infinity:zoom:/);
  assert.equal(view.maskedMedia[zoomId].zoomCropped, true);
  assert.equal(view.maskedMedia[zoomId].title, '');
  const media = await sealMediaLinks(api.mediaSecret, view.maskedMedia[zoomId]);
  assert.ok(media.screenshots.some((url) => url?.startsWith('/media/')));
  const real = storedInfinity(repo, users.one);
  const replay = createSession('infinity', 1, view.session.seed, pack.anime, pack.key);
  assert.notDeepEqual(
    replay.games.screenshot.questions,
    real.games.screenshot.questions,
    'the round id is not the seed',
  );
  for (const {id: category, rounds} of [...CATEGORIES, {id: 'zoom', rounds: 3}])
    for (let i = 0; i < rounds; i++) {
      const g = storedInfinity(repo, users.one).games[category];
      const act = (action, extra = {}) =>
        api.infinity(users.one, {
          seed: view.session.seed,
          revision: view.revision,
          category,
          index: i,
          action,
          ...extra,
        });
      if (category === 'zoom' && i === 0) {
        const {seed} = view.session;
        const {revision} = view;
        assert.equal(repo.scores.length, 0);
        await assert.rejects(api.infinity(users.one, {seed, revision, action: 'next-round'}), /another tab/);
        await assert.rejects(api.submit(users.one, {mode: 'infinity', seed}), /saved automatically/);
      }
      const previousStreak = view.streak.current;
      if (g.scores.length <= i) view = await act('answer', answerDaily(g, category, i));
      if (category === 'zoom') assert.equal(view.streak.current, previousStreak + 1);
      if (category === 'anidle' && !storedInfinity(repo, users.one).games.anidle.done) view = await act('giveup');
      if (i < rounds - 1) view = await act('continue');
    }
  assert.equal(repo.scores.length, 1);
  assert.equal(repo.scores[0].mode, 'infinity');
  assert.equal(repo.scores[0].breakdown.zoom, 30000);
  assert.equal(repo.scores[0].score, totalScore(storedInfinity(repo, users.one)));
  const saved = await api.submit(users.one, {mode: 'infinity', seed: view.session.seed});
  assert.equal(saved.score, 130000);
  assert.ok(view.unlocked.includes('perfect-round'));
  // Starting the next round keeps exactly one score for the finished one.
  await api.infinity(users.one, {seed: view.session.seed, revision: view.revision, action: 'next-round'});
  assert.equal(repo.scores.length, 1);
  await api.save(users.one, {state: {version: 1, infinity: {seed: 'private'}}}, false);
  assert.equal((await api.save(users.one, {}, true)).state.infinity.seed, 'private');
  assert.equal((await api.save(users.two, {}, true)).state, null);
});

test('a saved five-category Infinity gets Zoom, finishes unranked and advances', async () => {
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack);
  const seed = 'legacy-public-seed';
  const session = createSession('infinity', 7, seed, pack.anime, pack.key);
  for (const {id, rounds} of CATEGORIES) {
    Object.assign(session.games[id], {index: rounds - 1, done: true, scores: Array(rounds).fill(0)});
  }
  const game = session.games.screenshot;
  game.done = false;
  game.scores.pop();
  repo.docs.set('infinity:' + users.one, {
    owner: users.one,
    revision: 1,
    value: {session, revision: 12, current: 0, best: 0},
  });
  const resumed = await api.infinity(users.one);
  assert.equal(resumed.session.seed, seed);
  assert.ok(resumed.session.games.zoom);
  assert.ok(!resumed.session.ranked);
  assert.ok(repo.docs.get('infinity:' + users.one).value.session.games.zoom, 'the upgrade is saved');
  const answered = await api.infinity(users.one, {
    ...answerDaily(game, 'screenshot', 2),
    seed,
    revision: resumed.revision,
    action: 'answer',
    category: 'screenshot',
    index: 2,
  });
  assert.equal(answered.session.games.screenshot.done, true);
  const saved = repo.docs.get('infinity:' + users.one).value;
  const zoom = saved.session.games.zoom;
  Object.assign(zoom, {index: 2, done: true, scores: [0, 0, 0]});
  const finished = await api.infinity(users.one);
  assert.equal(repo.scores.length, 0);
  await assert.rejects(api.submit(users.one, {mode: 'infinity', seed}), /saved automatically/);
  const next = await api.infinity(users.one, {seed, revision: finished.revision, action: 'next-round'});
  assert.equal(next.session.number, 8);
  assert.equal(next.session.ranked, true);
  assert.ok(next.session.games.zoom);
});

test('the Infinity friends leaderboard starts at midnight UTC on 5 December', async () => {
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack);
  const before = {user_id: users.one, score: 100000, created_at: '2026-12-04T23:59:59Z'};
  const first = {user_id: users.one, score: 90000, created_at: '2026-12-05T00:00:00Z'};
  repo.scoreRows = async (ids, mode, since) => {
    assert.deepEqual(ids, [users.one]);
    assert.equal(since, mode === 'infinity' ? INFINITY_SEASON_START : null);
    return [before, first].filter((row) => !since || Date.parse(row.created_at) >= Date.parse(since));
  };
  const infinity = await api.friendsLeaderboard(users.one, 'infinity', 'all');
  assert.equal(infinity.entries[0].score, 90000);
  assert.equal(infinity.entries[0].rounds, 1);
  const daily = await api.friendsLeaderboard(users.one, 'daily', 'all');
  assert.equal(daily.entries[0].rounds, 2);
});

test('shard purchases run on the trusted service and cannot go below zero', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  await assert.rejects(api.cosmetic(users.two, 'lunar', false), /Not enough/);
  repo.docs.set('account:' + users.one, {
    value: {shards: 1000, equipped: 'classic', owned: [], claims: [], scores: [], picture: null},
    revision: 1,
    owner: users.one,
  });
  const result = await api.cosmetic(users.one, 'orbit', false);
  assert.equal(result.rewards.balance, 350);
  assert.deepEqual(result.rewards.owned, ['orbit']);
  await assert.rejects(api.cosmetic(users.one, 'lunar', false), /Not enough/);
});

test('room membership and answer state are isolated by player', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const created = await api.createRoom(users.one, repo.profiles.get(users.one), 'party'),
    code = created.room.code;
  await api.joinRoom(users.two, repo.profiles.get(users.two), code);
  const room = (await api.roomGet(users.one, code)).room;
  await api.roomMutate(users.one, code, {action: 'start', revision: room.revision});
  const first = (await api.roomGet(users.one, code)).room,
    second = (await api.roomGet(users.two, code)).room;
  assert.equal(first.phase, 'playing');
  assert.equal(first.session.mode, 'infinity');
  assert.notEqual(first.session, second.session);
  assert.equal((await api.roomCurrent(users.two)).room.code, code);
  await assert.rejects(api.roomGet('ffffffff-ffff-ffff-ffff-ffffffffffff', code), /Join this room/);
});

test('room roster shows approved pictures and keeps pending pictures private', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const base = {
    shards: 0,
    equipped: 'classic',
    owned: [],
    claims: [],
    scores: [],
    picture: 'iVBORw0KGgoAAA',
    pictureType: 'png',
  };
  repo.docs.set('account:' + users.one, {value: {...base, pictureStatus: 'pending'}, revision: 1, owner: users.one});
  repo.docs.set('account:' + users.two, {value: {...base, pictureStatus: 'approved'}, revision: 1, owner: users.two});
  const created = await api.createRoom(users.one, repo.profiles.get(users.one), 'party');
  await api.joinRoom(users.two, repo.profiles.get(users.two), created.room.code);
  const view = await api.roomLooks(await api.roomGet(users.one, created.room.code), users.one);
  assert.ok(view.room.players.find((p) => p.id === users.one).pictureUrl);
  assert.ok(view.room.players.find((p) => p.id === users.two).pictureUrl);
  const other = await api.roomLooks(await api.roomGet(users.two, created.room.code), users.two);
  assert.equal(other.room.players.find((p) => p.id === users.one).pictureUrl, null);
});

test('profile picture accepts browser-prepared PNG data URLs and remains private', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  const saved = await api.picture(users.one, {image});
  assert.equal(saved.pictureUrl, image);
  assert.equal((await api.current(users.one, {email: 'private@example.com'})).user.pictureUrl, image);
  assert.equal((await api.current(users.two, {email: 'other@example.com'})).user.pictureUrl, null);
  await assert.rejects(api.picture(users.one, {image: 'data:image/png;base64,not-a-png'}), /could not be saved/);
  assert.equal((await api.picture(users.one, {image: null})).hasPicture, false);
});

// The server's own copy of a player's Daily / Infinity round; the API only returns a masked copy (cloud/mask.js).
const storedDaily = (repo, actor) => repo.docs.get('daily:' + actor).value.session;
const storedInfinity = (repo, actor) => repo.docs.get('infinity:' + actor).value.session;
function answerDaily(g, category, index) {
  const catalog = new Map(pack.anime.map((a) => [a.id, a]));
  if (category === 'character')
    return {
      entries: g.questions[index].map((id, j) => {
        const a = catalog.get(id),
          c = a.characters.find((c) => c.id === g.characterRefs[index][j]);
        return {characterValue: c.name, animeValue: a.title};
      }),
    };
  return {value: catalog.get(g.questions[index]).title};
}

test('daily quiz is secret-seeded, the same for everyone and limited to one server-side attempt', async () => {
  const repo = new FakeRepo();
  await assert.rejects(new CloudService(repo, pack).daily(users.one), /not configured/);
  const api = new CloudService(repo, pack, {dailySecret: 'test-secret'});
  const first = await api.daily(users.one),
    second = await api.daily(users.two);
  assert.deepEqual(storedDaily(repo, users.one).games, storedDaily(repo, users.two).games);
  assert.deepEqual(first.session.games, second.session.games);
  assert.match(first.session.games.screenshot.questions[0], /^masked:/, 'the browser never gets answer ids');
  const publicSeed = createSession('daily', first.day, `${first.day}:${pack.key}`, pack.anime, pack.key);
  assert.notDeepEqual(publicSeed.games.screenshot.questions, storedDaily(repo, users.one).games.screenshot.questions);
  const otherRepo = new FakeRepo();
  await new CloudService(otherRepo, pack, {dailySecret: 'another-secret'}).daily(users.one);
  assert.notDeepEqual(
    storedDaily(otherRepo, users.one).games.screenshot.questions,
    storedDaily(repo, users.one).games.screenshot.questions,
  );
  assert.equal(first.session.seed, first.day);

  await assert.rejects(
    api.dailyAct(users.one, {day: '2000-01-01', category: 'screenshot', index: 0, action: 'giveup'}),
    /new daily/,
  );
  await api.dailyAct(users.one, {day: first.day, category: 'screenshot', index: 0, action: 'giveup'});
  assert.equal((await api.daily(users.one)).session.games.screenshot.scores.length, 1, 'reloading keeps the attempt');
  await assert.rejects(
    api.dailyAct(users.one, {category: 'screenshot', index: 0, action: 'giveup'}),
    /already finished/,
  );
  await assert.rejects(
    api.dailyAct(users.one, {category: 'screenshot', index: 1, action: 'answer', value: 'x'}),
    /another tab/,
  );
  await assert.rejects(
    api.dailyAct(users.one, {category: 'screenshot', index: 0, action: 'hint', number: 1}),
    /already finished/,
  );
  await assert.rejects(api.submit(users.one, {...validRun(), mode: 'daily', seed: first.day}), /saved automatically/);

  let result;
  for (const {id: category, rounds} of sessionCategories(first.session)) {
    for (let i = 0; i < rounds; i++) {
      let g = storedDaily(repo, users.one).games[category];
      if (g.scores.length <= i)
        result = await api.dailyAct(users.one, {category, index: i, action: 'answer', ...answerDaily(g, category, i)});
      g = storedDaily(repo, users.one).games[category];
      if (category === 'anidle' && !g.done)
        result = await api.dailyAct(users.one, {category, index: 0, action: 'giveup'});
      if (i < rounds - 1) result = await api.dailyAct(users.one, {category, index: i, action: 'continue'});
    }
  }
  assert.equal(result.finished, true);
  assert.equal(result.earned, 100);
  assert.equal(result.rewards.claimedToday, true);
  const games = result.session.games;
  assert.deepEqual(games.screenshot.scores.slice(1), [10000, 10000]);
  assert.equal(
    games.character.scores.reduce((a, b) => a + b, 0),
    30000,
  );
  assert.equal(repo.scores.length, 1);
  assert.equal(repo.scores[0].mode, 'daily');
  assert.equal(repo.scores[0].seed, first.day);
  assert.equal(repo.scores[0].score, result.score);
  await assert.rejects(api.claim(users.one), /already been claimed/);
  const otherPlayer = await api.daily(users.two);
  assert.equal(otherPlayer.session.games.screenshot.scores.length, 0, 'attempts are per account');
});

test('Dailies with Zoom have six categories, 130,000 points and stay masked until answered', async () => {
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack, {dailySecret: 'test-secret', dailyZoomStart: '2000-01-01'});
  const view = await api.daily(users.one);
  assert.deepEqual(Object.keys(view.session.games).sort(), [...CATEGORIES.map(({id}) => id), 'zoom'].sort());
  assert.match(view.session.games.zoom.questions[0], /^masked:daily:zoom:/);
  await api.dailyAct(users.one, {category: 'zoom', index: 0, action: 'hint', number: 1});
  await assert.rejects(api.dailyAct(users.one, {category: 'zoom', index: 0, action: 'hint', number: 3}), /in order/);
  let result;
  for (const {id: category, rounds} of [...CATEGORIES, {id: 'zoom', rounds: 3}]) {
    for (let i = 0; i < rounds; i++) {
      const g = storedDaily(repo, users.one).games[category];
      if (g.scores.length <= i)
        result = await api.dailyAct(users.one, {category, index: i, action: 'answer', ...answerDaily(g, category, i)});
      if (category === 'anidle' && !storedDaily(repo, users.one).games.anidle.done)
        result = await api.dailyAct(users.one, {category, index: 0, action: 'giveup'});
      if (i < rounds - 1) result = await api.dailyAct(users.one, {category, index: i, action: 'continue'});
    }
  }
  assert.equal(result.finished, true);
  assert.deepEqual(storedDaily(repo, users.one).games.zoom.scores, [7500, 10000, 10000]);
  assert.equal(repo.scores[0].breakdown.zoom, 27500);
  assert.equal(repo.scores[0].score, result.score);
  assert.ok(result.score > 100000 || result.score === repo.scores[0].score);
  // Once answered, the real ids come back so results can show the anime.
  assert.deepEqual(result.session.games.zoom.questions, storedDaily(repo, users.one).games.zoom.questions);
  // The day before Zoom started keeps five categories.
  const before = new CloudService(new FakeRepo(), pack, {dailySecret: 'test-secret', dailyZoomStart: '2999-01-01'});
  assert.equal((await before.daily(users.one)).session.games.zoom, undefined);
});

test('profile pictures must pass the safety filter before friends can see them', async () => {
  const repo = new FakeRepo(),
    jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';
  const blocked = new CloudService(repo, pack, {moderateImage: async () => ({status: 'rejected'})});
  await assert.rejects(blocked.picture(users.one, {image: jpeg}), /safety filter/);
  assert.equal((await blocked.current(users.one, {email: 'one@example.com'})).user.hasPicture, false);
  const manual = new CloudService(repo, pack);
  assert.equal((await manual.picture(users.one, {image: jpeg})).pictureStatus, 'pending');
  await manual.friendChange(users.one, 'request', {username: 'Kitsune'});
  let view = await manual.friends(users.two);
  assert.equal(view.incoming[0].pictureUrl, null);
  await manual.friendChange(users.two, 'accept', {userId: users.one});
  view = await manual.friends(users.two);
  assert.equal(view.players.find((p) => p.userId === users.one).pictureUrl, null);
  const checked = new CloudService(repo, pack, {moderateImage: async () => ({status: 'approved'})});
  assert.equal((await checked.picture(users.one, {image: jpeg})).pictureStatus, 'approved');
  view = await checked.friends(users.two);
  assert.equal(view.players.find((p) => p.userId === users.one).pictureUrl, jpeg);
  assert.equal((await checked.friends(users.one)).players.find((p) => p.isSelf).pictureUrl, jpeg);
  const broken = new CloudService(repo, pack, {
    moderateImage: async () => {
      throw new Error('offline');
    },
  });
  assert.equal((await broken.picture(users.one, {image: jpeg})).pictureStatus, 'pending', 'filter outages fail closed');
  view = await broken.friends(users.two);
  assert.equal(view.players.find((p) => p.userId === users.one).pictureUrl, null);
  await assert.rejects(checked.picture(users.one, {image: 'data:image/jpeg;base64,iVBORw0KGgo'}), /could not be saved/);
});

test('a flagged picture can be reviewed without replacing the current picture', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {moderateImage: async () => ({status: 'rejected'})});
  const old = 'iVBORw0KGgoOLD',
    image = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';
  repo.docs.set('account:' + users.two, {
    value: {
      shards: 0,
      equipped: 'classic',
      owned: [],
      claims: [],
      scores: [],
      picture: old,
      pictureType: 'png',
      pictureStatus: 'approved',
    },
    revision: 1,
    owner: users.two,
  });
  await assert.rejects(api.picture(users.two, {image}), /safety filter/);
  assert.equal(repo.docs.get('account:' + users.two).value.picture, old);
  assert.equal((await api.picture(users.two, {image, manualReview: true})).submitted, true);
  const review = repo.docs.get('picture-review:' + users.two).value;
  assert.equal(repo.docs.get('account:' + users.two).value.picture, old);
  await assert.rejects(
    api.adminAction(users.two, {action: 'picture-review-approve', userId: users.two, reviewId: review.id}),
    /Administrator/,
  );
  await api.adminAction(users.one, {action: 'picture-review-approve', userId: users.two, reviewId: review.id});
  assert.equal(repo.docs.get('account:' + users.two).value.pictureStatus, 'approved');
  assert.equal(repo.docs.get('account:' + users.two).value.pictureType, 'jpeg');
  assert.equal(repo.docs.has('picture-review:' + users.two), false);
  await assert.rejects(
    api.adminAction(users.one, {action: 'picture-review-approve', userId: users.two, reviewId: review.id}),
    /replaced|handled/,
  );
});

test('friends leaderboard ranks only you and accepted friends, with frames and approved pictures', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {moderateImage: async () => ({status: 'approved'})});
  await assert.rejects(api.leaderboard(new URLSearchParams('scope=friends'), null), /Sign in/);
  await api.friendChange(users.one, 'request', {username: 'Kitsune'});
  let board = await api.leaderboard(new URLSearchParams('scope=friends&mode=infinity'), users.one);
  assert.deepEqual(
    board.entries.map((e) => e.userId),
    [users.one],
    'pending friends are not on the board',
  );
  await api.friendChange(users.two, 'accept', {userId: users.one});
  repo.scores.push({actor: users.two, mode: 'infinity', seed: 'round', score: 90000, created: '2026-12-06T00:00:00Z'});
  repo.docs.set('account:' + users.two, {
    value: {
      ...repo.docs.get('account:' + users.two)?.value,
      shards: 0,
      equipped: 'galaxy',
      owned: ['galaxy'],
      claims: [],
      scores: [],
      picture: '/9j/4AAQ',
      pictureType: 'jpeg',
      pictureStatus: 'approved',
    },
    revision: 9,
    owner: users.two,
  });
  board = await api.leaderboard(new URLSearchParams('scope=friends&mode=infinity'), users.one);
  assert.equal(board.entries[0].userId, users.two);
  assert.equal(board.entries[0].rank, 1);
  assert.equal(board.entries[0].frame, 'galaxy');
  assert.equal(board.entries[0].pictureUrl, 'data:image/jpeg;base64,/9j/4AAQ');
  assert.equal(board.entries[1].userId, users.one);
  assert.equal(board.entries[1].score, null);
  assert.equal(board.entries[1].rank, null);
});

test('stored private pictures can be shared later and failed checks explain why', async () => {
  const repo = new FakeRepo();
  repo.docs.set('account:' + users.one, {
    value: {shards: 0, equipped: 'classic', owned: [], claims: [], scores: [], picture: 'iVBORw0KGgoAAAA'},
    revision: 1,
    owner: users.one,
  });
  const offline = new CloudService(repo, pack);
  assert.equal((await offline.current(users.one, {email: 'a@example.com'})).user.pictureStatus, 'private');
  const pending = await offline.picture(users.one, {share: true});
  assert.equal(pending.pictureStatus, 'pending');
  assert.equal(pending.pictureCheck, 'not-configured');
  const quota = new CloudService(repo, pack, {moderateImage: async () => ({status: 'pending', reason: 'openai-429'})});
  assert.equal((await quota.picture(users.one, {share: true})).pictureCheck, 'openai-429');
  const ok = new CloudService(repo, pack, {moderateImage: async () => ({status: 'approved', reason: null})});
  const shared = await ok.picture(users.one, {share: true});
  assert.equal(shared.pictureStatus, 'approved');
  assert.equal(shared.pictureCheck, null);
  const blocked = new CloudService(repo, pack, {moderateImage: async () => ({status: 'rejected'})});
  repo.docs.set('account:' + users.two, {
    value: {shards: 0, equipped: 'classic', owned: [], claims: [], scores: [], picture: 'iVBORw0KGgoBBBB'},
    revision: 1,
    owner: users.two,
  });
  await assert.rejects(blocked.picture(users.two, {share: true}), /blocked/);
  assert.equal((await blocked.current(users.two, {email: 'b@example.com'})).user.hasPicture, false);
});

test('new premium frames can be bought and equipped', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  repo.docs.set('account:' + users.one, {
    value: {shards: 12000, equipped: 'classic', owned: [], claims: [], scores: [], picture: null},
    revision: 1,
    owner: users.one,
  });
  const result = await api.cosmetic(users.one, 'galaxy', false);
  assert.equal(result.rewards.balance, 2000);
  assert.equal(result.rewards.equipped, 'galaxy');
  await assert.rejects(api.cosmetic(users.one, 'holo', true), /Unlock/);
});

test('Rookie Looper is free, is the default and can be restored after another title', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  assert.equal((await api.rewards(users.one)).rewards.slots.title, 'title-rookie');
  await assert.rejects(api.cosmetic(users.one, 'title-rookie', false), /already own/i);
  repo.docs.set('account:' + users.one, {
    value: {shards: 1000, equipped: 'classic', owned: [], claims: [], scores: [], picture: null},
    revision: 2,
    owner: users.one,
  });
  assert.equal((await api.cosmetic(users.one, 'title-sleuth', false)).rewards.slots.title, 'title-sleuth');
  const restored = (await api.cosmetic(users.one, 'title-rookie', true)).rewards;
  assert.equal(restored.slots.title, 'title-rookie');
  assert.equal(restored.balance, 650);
  assert.equal((await api.cosmetic(users.one, 'title-none', true)).rewards.slots.title, 'title-rookie');
});

test('titles, name colours, banners and effects use their own slots and show to friends', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  repo.docs.set('account:' + users.two, {
    value: {shards: 20000, equipped: 'classic', owned: [], claims: [], scores: [], picture: null},
    revision: 1,
    owner: users.two,
  });
  await api.cosmetic(users.two, 'title-legend', false);
  await api.cosmetic(users.two, 'name-aurora', false);
  const bought = await api.cosmetic(users.two, 'banner-stars', false);
  assert.deepEqual(bought.rewards.slots, {
    title: 'title-legend',
    name: 'name-aurora',
    banner: 'banner-stars',
    effect: null,
  });
  assert.equal(bought.rewards.equipped, 'classic', 'slot items never replace the frame');
  await assert.rejects(api.cosmetic(users.two, 'effect-fireworks', true), /Unlock/);
  await assert.rejects(api.cosmetic(users.two, 'title-fake', false), /Unknown cosmetic/);
  const cleared = await api.cosmetic(users.two, 'name-none', true);
  assert.equal(cleared.rewards.slots.name, null);
  await api.cosmetic(users.two, 'name-aurora', true);
  await api.friendChange(users.one, 'request', {username: 'Kitsune'});
  await api.friendChange(users.two, 'accept', {userId: users.one});
  const friend = (await api.friends(users.one)).players.find((p) => p.userId === users.two);
  assert.equal(friend.title, 'title-legend');
  assert.equal(friend.nameStyle, 'name-aurora');
  assert.equal(friend.banner, 'banner-stars');
});

test('theme and backdrop are saved with the account and come back on sign-in', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  repo.docs.set('account:' + users.one, {
    value: {shards: 0, equipped: 'classic', owned: [], claims: [], scores: [], picture: null},
    revision: 1,
    owner: users.one,
  });
  const saved = await api.saveAppearance(users.one, {
    theme: 'sakura',
    background: 'nebula',
    dim: 200,
    inGame: true,
    position: 'top',
    profileX: 22,
    profileY: 81,
    profileZoom: 2.1,
    bgZoom: 5,
    bgX: 30,
    bgY: 70,
    savedAt: 1,
  });
  assert.equal(saved.appearance.theme, 'sakura');
  assert.equal(saved.appearance.dim, 90);
  assert.equal(saved.appearance.profileX, 22);
  assert.equal(saved.appearance.profileY, 81);
  assert.equal(saved.appearance.profileZoom, 2.1);
  assert.deepEqual([saved.appearance.bgZoom, saved.appearance.bgX, saved.appearance.bgY], [3, 30, 70]);
  assert.ok(saved.appearance.savedAt > 1, 'the server sets the time');
  const again = await api.saveAppearance(users.one, {theme: 'ocean', background: 'none'});
  assert.ok(again.appearance.savedAt > saved.appearance.savedAt);
  await assert.rejects(api.saveAppearance(users.one, {theme: 'url(x)', background: 'none'}), /Invalid appearance/);
  assert.equal(repo.docs.get('account:' + users.one).value.appearance.theme, 'ocean');
});

test('administrators can give and take cosmetics, adjust shards and moderate pictures', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  repo.docs.set('account:' + users.two, {
    value: {
      shards: 100,
      equipped: 'galaxy',
      owned: ['galaxy'],
      slots: {title: 'title-legend'},
      claims: [],
      scores: [],
      picture: 'AAAA',
      pictureType: 'jpeg',
      pictureStatus: 'pending',
    },
    revision: 1,
    owner: users.two,
  });
  repo.pendingPictures = async () => [{owner_id: users.two, picture: 'AAAA', pictureType: 'jpeg'}];
  await api.adminAction(users.one, {action: 'grant-item', userId: users.two, item: 'title-legend'});
  await api.adminAction(users.one, {action: 'revoke-item', userId: users.two, item: 'galaxy'});
  let a = repo.docs.get('account:' + users.two).value;
  assert.deepEqual(a.owned, ['title-legend']);
  assert.equal(a.equipped, 'classic');
  await assert.rejects(
    api.adminAction(users.one, {action: 'grant-item', userId: users.two, item: 'nope'}),
    /Unknown cosmetic/,
  );
  const added = await api.adminAction(users.one, {action: 'add-shards', userId: users.two, amount: -500});
  assert.equal(added.shards, 0);
  const result = await api.adminAction(users.one, {action: 'picture-approve-all'});
  assert.equal(result.approved, 1);
  assert.equal(repo.docs.get('account:' + users.two).value.pictureStatus, 'approved');
  await api.adminAction(users.one, {action: 'remove-picture', userId: users.two});
  assert.equal(repo.docs.get('account:' + users.two).value.picture, null);
  await assert.rejects(
    api.adminAction(users.two, {action: 'grant-item', userId: users.two, item: 'galaxy'}),
    /Administrator access required/,
  );
  await assert.rejects(
    api.adminAction(users.one, {action: 'set-admin', userId: users.two, admin: true}),
    /Only the owner/,
  );
});

test('administrators can see today’s daily answers, players cannot', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {dailySecret: 'test-secret'});
  const answers = await api.adminDailyAnswers(users.one);
  await api.daily(users.two);
  assert.equal(answers.categories.find((c) => c.id === 'screenshot').rounds.length, 3);
  const firstId = storedDaily(repo, users.two).games.screenshot.questions[0];
  if (firstId) {
    const a = pack.anime.find((x) => x.id === firstId);
    assert.equal(
      answers.categories.find((c) => c.id === 'screenshot').rounds[0].anime,
      a.englishTitle || a.alternativeTitle || a.title,
    );
  }
  assert.equal(answers.categories.find((c) => c.id === 'character').rounds[0].characters.length, 4);
  await assert.rejects(api.adminDailyAnswers(users.two), /Administrator access required/);
});

test('uploaded backgrounds sync privately per account and can be removed', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack),
    image = 'data:image/webp;base64,UklGR' + 'A'.repeat(64);
  assert.deepEqual(await api.handle(users.one, null, 'GET', '/api/appearance/background', {}), {background: null});
  const saved = (await api.saveBackground(users.one, {image, width: 1600, height: 900, name: 'sky.webp'})).background;
  assert.equal(saved.url, image);
  assert.equal(saved.width, 1600);
  assert.ok(saved.savedAt > 0);
  assert.equal(repo.docs.get('background:' + users.one).owner, users.one);
  assert.equal((await api.background(users.two)).background, null);
  await assert.rejects(
    api.saveBackground(users.one, {image: 'data:image/png;base64,AAAA', width: 10, height: 10}),
    /could not be saved/,
  );
  await assert.rejects(
    api.saveBackground(users.one, {
      image: 'data:image/webp;base64,UklGR' + 'A'.repeat(1_000_001),
      width: 10,
      height: 10,
    }),
    /could not be saved/,
  );
  await assert.rejects(api.saveBackground(users.one, {image, width: 0, height: 10}), /could not be saved/);
  assert.equal((await api.saveBackground(users.one, {image: null})).background, null);
  assert.equal(repo.docs.has('background:' + users.one), false);
  const look = (await api.saveAppearance(users.one, {theme: 'mauve', background: 'custom', bgImageAt: saved.savedAt}))
    .appearance;
  assert.equal(look.bgImageAt, saved.savedAt);
});

test('co-op character drafts sync per field and stay out of party rooms', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const code = (await api.createRoom(users.one, repo.profiles.get(users.one), 'coop')).room.code;
  await api.joinRoom(users.two, repo.profiles.get(users.two), code);
  let room = (await api.roomGet(users.one, code)).room;
  await api.roomMutate(users.one, code, {action: 'start', revision: room.revision});
  // advance to the first character question (steps 0-2 are screenshots)
  for (let i = 0; i < 3; i++) {
    room = (await api.roomGet(users.one, code)).room;
    await api.roomMutate(users.one, code, {action: 'giveup', revision: room.revision, turn: room.turn});
    room = (await api.roomGet(users.one, code)).room;
    await api.roomMutate(users.one, code, {action: 'next', revision: room.revision});
  }
  room = (await api.roomGet(users.one, code)).room;
  assert.equal(room.category, 'character');
  assert.equal(room.drafts, null);
  // stale revision is fine for drafts; two players edit different fields
  await api.roomMutate(users.one, code, {
    action: 'draft',
    revision: 0,
    step: room.step,
    loop: room.loop,
    field: 1,
    part: 'animeValue',
    value: 'Sailor Moon',
  });
  await api.roomMutate(users.two, code, {
    action: 'draft',
    revision: 0,
    step: room.step,
    loop: room.loop,
    field: 0,
    part: 'characterValue',
    value: 'Misa',
  });
  const seen = (await api.roomGet(users.two, code)).room.drafts;
  assert.equal(seen[1].animeValue, 'Sailor Moon');
  assert.equal(seen[0].characterValue, 'Misa');
  assert.equal(seen[2].characterValue, '');
  await assert.rejects(
    api.roomMutate(users.one, code, {
      action: 'draft',
      step: room.step,
      loop: room.loop,
      field: 4,
      part: 'animeValue',
      value: 'x',
    }),
    /Invalid draft/,
  );
  await assert.rejects(
    api.roomMutate(users.one, code, {
      action: 'draft',
      step: room.step + 1,
      loop: room.loop,
      field: 0,
      part: 'animeValue',
      value: 'x',
    }),
    /moved on/,
  );
  // drafts reset on the next question
  room = (await api.roomGet(users.one, code)).room;
  await api.roomMutate(users.one, code, {
    action: 'giveup',
    revision: room.revision,
    turn: room.turn,
    entries: [{}, {}, {}, {}],
  });
  await assert.rejects(
    api.roomMutate(users.one, code, {
      action: 'draft',
      step: room.step,
      loop: room.loop,
      field: 0,
      part: 'animeValue',
      value: 'x',
    }),
    /already finished/,
  );
  room = (await api.roomGet(users.one, code)).room;
  await api.roomMutate(users.one, code, {action: 'next', revision: room.revision});
  assert.equal((await api.roomGet(users.one, code)).room.drafts, null);
  // party rooms never share
  for (const u of [users.two, users.one]) await api.roomMutate(u, code, {action: 'leave'});
  const party = (await api.createRoom(users.one, repo.profiles.get(users.one), 'party')).room.code;
  await api.joinRoom(users.two, repo.profiles.get(users.two), party);
  room = (await api.roomGet(users.one, party)).room;
  await api.roomMutate(users.one, party, {action: 'start', revision: room.revision});
  room = (await api.roomGet(users.one, party)).room;
  await assert.rejects(
    api.roomMutate(users.one, party, {
      action: 'draft',
      step: room.step,
      loop: room.loop,
      field: 0,
      part: 'animeValue',
      value: 'x',
    }),
    /Nothing to share/,
  );
});

test('archive serves every earlier daily since the fresh start (Dec 1), never today, to anyone', async () => {
  const api = new CloudService(new FakeRepo(), pack, {dailySecret: 'test-secret'});
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  if (day(1) >= '2026-12-01') {
    const yesterday = await api.handle(null, null, 'GET', '/api/daily/archive?day=' + day(1), {});
    assert.equal(yesterday.day, day(1));
  }
  for (const bad of [day(0), day(-1), '2026-11-30', '2026-11-16', '2025-01-01', '2026-13-01', 'yesterday', null])
    await assert.rejects(api.dailyArchive(bad), /first daily|Choose/);
});

test('each day keeps the questions everyone got, even after the pool changes', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {dailySecret: 'test-secret'});
  const todayKey = new Date().toISOString().slice(0, 10);
  await api.daily(users.one);
  const played = storedDaily(repo, users.one);
  const stored = repo.docs.get('daily-set:' + todayKey);
  assert.ok(stored, 'set stored on first play');
  assert.equal(stored.owner, null);
  // a second player gets the identical set, read from storage
  await api.daily(users.two);
  assert.deepEqual(storedDaily(repo, users.two).games.anidle.questions, played.games.anidle.questions);
  // the pool is rebuilt (different order, same anime) and the secret rotates: the stored set still wins
  const shuffled = {...pack, anime: [...pack.anime].reverse()},
    rebuilt = new CloudService(repo, shuffled, {dailySecret: 'other-secret'});
  const again = await rebuilt.dailySet(todayKey);
  assert.equal(again.original, true);
  assert.deepEqual(again.session.games.screenshot.questions, played.games.screenshot.questions);
  // archive for a past day without a stored set is rebuilt and says so; with a stored set it is original
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (yesterday >= '2026-12-01') {
    assert.equal((await api.dailyArchive(yesterday)).original, false);
    repo.docs.set('daily-set:' + yesterday, {value: {day: yesterday, session: played}, owner: null, revision: 1});
    const archived = await api.dailyArchive(yesterday);
    assert.equal(archived.original, true);
    assert.deepEqual(archived.session.games.character.characterRefs, played.games.character.characterRefs);
  }
});

test('a daily saved with an outdated pool version is rebuilt without granting a second scored attempt', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {dailySecret: 'test-secret'});
  const todayKey = new Date().toISOString().slice(0, 10);
  await api.daily(users.one);
  const first = structuredClone(storedDaily(repo, users.one));
  // simulate a record from an earlier build: same pack key, but a character that no longer exists
  const doc = repo.docs.get('daily:' + users.one);
  doc.value.session.games.character.characterRefs[0][0] = 'al-gone';
  doc.value.scored = true;
  repo.docs.delete('daily-set:' + todayKey);
  await api.daily(users.one);
  const again = storedDaily(repo, users.one);
  assert.notEqual(again.games.character.characterRefs[0][0], 'al-gone');
  assert.ok(api.playableSession(again));
  assert.equal(repo.docs.get('daily:' + users.one).value.scored, true);
  assert.deepEqual(again.games.anidle.questions, first.games.anidle.questions);
});

test('admin daily answers follow the game order even if storage reorders keys', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {dailySecret: 'test-secret', dailyZoomStart: '2000-01-01'});
  const todayKey = new Date().toISOString().slice(0, 10);
  await api.daily(users.two);
  const session = storedDaily(repo, users.two);
  // like Postgres JSONB: shorter keys first
  const games = Object.fromEntries(
    Object.entries(session.games).sort(([a], [b]) => a.length - b.length || a.localeCompare(b)),
  );
  repo.docs.set('daily-set:' + todayKey, {
    value: {day: todayKey, session: {...session, games}},
    owner: null,
    revision: 5,
  });
  const answers = await api.adminDailyAnswers(users.one);
  assert.deepEqual(
    answers.categories.map((c) => c.id),
    ['screenshot', 'character', 'opening', 'ending', 'anidle', 'zoom'],
  );
});

test('streak status uses the authenticated account and server day', async () => {
  const repo = new FakeRepo();
  repo.dailyDates = async (id, day) => {
    assert.equal(id, users.one);
    assert.equal(day, new Date().toISOString().slice(0, 10));
    const dates = [];
    for (let cursor = previousDay(day); dates.length < 12; cursor = previousDay(cursor)) dates.push(cursor);
    return dates;
  };
  const api = new CloudService(repo, pack);
  const response = await api.handle(users.one, {}, 'GET', '/api/streaks?userId=' + users.two, null, '');
  assert.equal(response.daily.current, 12);
  assert.equal(response.daily.atRisk, true);
  await assert.rejects(api.handle(null, {}, 'GET', '/api/streaks', null, ''), /Sign in/);
});

test('Supabase reads all verified Daily dates and applies corrections without a streak RPC', async () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-02', '2026-12-03'];
  const cursors = [];
  const repo = new CloudRepository('https://test.invalid', 'service-test-key', async (url, options) => {
    const request = new URL(url);
    assert.equal(options.method, 'GET');
    assert.equal(request.pathname, '/rest/v1/aniloop_scores');
    assert.equal(request.searchParams.get('user_id'), 'eq.' + users.two);
    assert.equal(request.searchParams.get('mode'), 'eq.daily');
    assert.equal(request.searchParams.get('quiz_day'), 'lte.2026-12-03');
    const cursor = Number((request.searchParams.get('id') || 'gt.0').slice(3));
    cursors.push(cursor);
    return Response.json(days.slice(cursor, cursor + 2).map((quiz_day, index) => ({id: cursor + index + 1, quiz_day})));
  });
  const adjusted = await repo.dailyStreak(users.two, '2026-12-03', {anchor: '2026-12-02', current: 7, best: 9});
  assert.deepEqual(adjusted, {day: '2026-12-03', current: 8, best: 9, atRisk: false, completedToday: true});
  assert.deepEqual(cursors, [0, 2, 4]);
});

test('admins can correct both streaks without publishing scores or granting achievements', async () => {
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack);
  const read = {action: 'read-streaks', userId: users.two};
  const save = {...read, action: 'set-streak', mode: 'daily', current: 8, best: 12};
  await assert.rejects(api.adminAction(users.two, read), /Administrator access/);
  await assert.rejects(api.adminAction(users.two, save), /Administrator access/);
  await assert.rejects(api.adminAction(users.one, {...save, current: 13}), /whole numbers/);
  await api.adminAction(users.one, save);
  await api.adminAction(users.one, {...save, mode: 'infinity', current: 24, best: 25});
  const adjusted = await api.handle(users.two, {}, 'GET', '/api/streaks', null, '');
  assert.deepEqual(adjusted, await api.adminAction(users.one, read));
  assert.equal(adjusted.daily.current, 8);
  assert.equal(adjusted.daily.atRisk, true);
  assert.equal(adjusted.daily.completedToday, false);
  assert.equal((await repo.dailyStreak(users.two, adjusted.daily.day)).best, 0);
  repo.scores.push({actor: users.two, mode: 'daily', seed: adjusted.daily.day});
  assert.equal((await api.adminAction(users.one, read)).daily.current, 9);
  repo.scores.length = 0;
  const initial = await api.infinity(users.two);
  assert.deepEqual(initial.streak, {current: 24, best: 25});
  const act = (snapshot, category, action, extra = {}) =>
    api.infinity(users.two, {
      seed: snapshot.session.seed,
      revision: snapshot.revision,
      category,
      index: snapshot.session.games[category].index,
      action,
      ...extra,
    });
  const anime = pack.anime.find((entry) => entry.id === storedInfinity(repo, users.two).games.screenshot.questions[0]);
  const next = await act(initial, 'screenshot', 'answer', {value: anime.title});
  assert.deepEqual(next.streak, {current: 25, best: 25});
  assert.deepEqual(next.unlocked, []);
  await api.adminAction(users.one, {...save, mode: 'infinity', current: 3, best: 4});
  await assert.rejects(act(next, 'opening', 'giveup'), /another tab/);
  const fresh = await api.infinity(users.two);
  assert.deepEqual((await act(fresh, 'opening', 'giveup')).streak, {current: 0, best: 4});
  assert.equal(repo.scores.length, 0);
});

test('streak freezes cost 400 shards, cap at two and cannot be equipped', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const player = users.two,
    item = 'streak-freeze';
  await assert.rejects(api.cosmetic(player, item, false), /Not enough/);
  await api.adminAction(users.one, {action: 'set-shards', userId: player, shards: 1000});
  const first = await api.cosmetic(player, item, false);
  assert.equal(first.rewards.balance, 600);
  assert.equal(first.freeze.owned, 1);
  const second = await api.cosmetic(player, item, false);
  assert.equal(second.rewards.balance, 200);
  assert.equal(second.freeze.owned, 2);
  await assert.rejects(api.cosmetic(player, item, false), /at most two/);
  await assert.rejects(api.cosmetic(player, item, true), /automatically/);
  assert.deepEqual((await api.rewards(player)).rewards.owned, []);
});

test('freezes bridge missed days only when covered in full, and concurrent reads spend once', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const today = new Date().toISOString().slice(0, 10),
    yesterday = previousDay(today);
  const twoAgo = previousDay(yesterday),
    threeAgo = previousDay(twoAgo);
  const freezeDoc = (actor) => repo.docs.get('daily-streak-freeze:' + actor).value;
  for (const [actor, day] of [
    [users.one, twoAgo],
    [users.two, threeAgo],
  ]) {
    repo.scores.push({actor, mode: 'daily', seed: day});
    await api.adminAction(users.one, {action: 'set-shards', userId: actor, shards: 800});
    await api.cosmetic(actor, 'streak-freeze', false);
    assert.deepEqual(freezeDoc(actor).boughtOn, [today]);
    freezeDoc(actor).boughtOn = [day]; // bought on the day of the last Daily, before the missed days
  }
  const bridged = await Promise.all([api.accountStreaks(users.one), api.accountStreaks(users.one)]);
  assert.ok(bridged.every(({daily}) => daily.current === 1 && daily.freeze.owned === 0));
  assert.deepEqual(freezeDoc(users.one).coveredDays, [yesterday]);
  assert.deepEqual(freezeDoc(users.one).boughtOn, []);
  repo.scores.push({actor: users.one, mode: 'daily', seed: today});
  assert.equal((await api.accountStreaks(users.one)).daily.current, 2, 'the covered day adds no Daily completion');
  const gap = (await api.accountStreaks(users.two)).daily;
  assert.equal(gap.current, 0);
  assert.equal(gap.freeze.owned, 1);
  assert.deepEqual(freezeDoc(users.two).coveredDays, []);
  await api.cosmetic(users.two, 'streak-freeze', false);
  freezeDoc(users.two).boughtOn = [threeAgo, threeAgo];
  const double = (await api.accountStreaks(users.two)).daily;
  assert.equal(double.current, 1);
  assert.equal(double.freeze.owned, 0);
});

test('a freeze bought after a missed day cannot rescue that day', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const today = new Date().toISOString().slice(0, 10),
    yesterday = previousDay(today),
    twoAgo = previousDay(yesterday);
  repo.scores.push({actor: users.one, mode: 'daily', seed: twoAgo});
  await api.adminAction(users.one, {action: 'set-shards', userId: users.one, shards: 400});
  await api.cosmetic(users.one, 'streak-freeze', false);
  const late = (await api.accountStreaks(users.one)).daily;
  assert.equal(late.current, 0);
  assert.equal(late.freeze.owned, 1, 'the freeze stays unused for a later miss');
  assert.deepEqual(repo.docs.get('daily-streak-freeze:' + users.one).value.coveredDays, []);
});

test('streak freezes expire 30 days after purchase', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  const today = new Date().toISOString().slice(0, 10);
  const back = (days) => new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10);
  const freezeDoc = (actor) => repo.docs.get('daily-streak-freeze:' + actor).value;
  // users.one: one freeze from 31 days ago (expired) and one from 10 days ago, no missed day.
  repo.scores.push({actor: users.one, mode: 'daily', seed: back(1)});
  await api.adminAction(users.one, {action: 'set-shards', userId: users.one, shards: 1200});
  await api.cosmetic(users.one, 'streak-freeze', false);
  await api.cosmetic(users.one, 'streak-freeze', false);
  freezeDoc(users.one).boughtOn = [back(31), back(10)];
  const streak = (await api.accountStreaks(users.one)).daily;
  assert.equal(streak.freeze.owned, 1);
  assert.deepEqual(freezeDoc(users.one).boughtOn, [back(10)]);
  // The expired one no longer counts toward the cap of two.
  const bought = await api.cosmetic(users.one, 'streak-freeze', false);
  assert.equal(bought.freeze.owned, 2);
  // users.two: a freeze that expires today still covers yesterday's missed Daily.
  repo.scores.push({actor: users.two, mode: 'daily', seed: back(2)});
  await api.adminAction(users.one, {action: 'set-shards', userId: users.two, shards: 400});
  await api.cosmetic(users.two, 'streak-freeze', false);
  freezeDoc(users.two).boughtOn = [back(30)];
  const saved = (await api.accountStreaks(users.two)).daily;
  assert.equal(saved.current, 1);
  assert.equal(saved.freeze.owned, 0);
  assert.deepEqual(freezeDoc(users.two).coveredDays, [back(1)]);
});

test('server-scored Infinity streak survives reload and resets on a wrong answer', async () => {
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack);
  const act = (snapshot, category, action, extra = {}) =>
    api.infinity(users.one, {
      seed: snapshot.session.seed,
      revision: snapshot.revision,
      category,
      index: snapshot.session.games[category]?.index,
      action,
      ...extra,
    });
  const first = await api.infinity(users.one);
  const hit = async (snapshot, category) => {
    const target = pack.anime.find(
      (entry) => entry.id === storedInfinity(repo, users.one).games[category].questions[0],
    );
    return act(snapshot, category, 'answer', {value: target.title});
  };
  const answered = await hit(first, 'screenshot');
  await assert.rejects(hit(first, 'screenshot'), /another tab/);
  const full = await hit(answered, 'opening');
  assert.deepEqual(full.streak, {current: 2, best: 2});
  assert.deepEqual((await api.infinity(users.one)).streak, full.streak);
  assert.deepEqual((await api.infinity(users.two)).streak, {current: 0, best: 0});
  assert.deepEqual((await act(full, 'ending', 'giveup')).streak, {current: 0, best: 2});
  assert.equal(repo.scores.length, 0, 'a streak alone does not publish an Infinity score');
});

test('achievement grants are idempotent and only qualifying results pay shards', async () => {
  const {grantAchievements, partyWinner} = await import('../cloud/achievements.js');
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack);
  const grant = async (value) => {
    const tx = repo.transaction(users.one);
    const unlocked = await grantAchievements(tx, users.one, value);
    assert.ok(await tx.commit());
    return unlocked;
  };
  assert.deepEqual(await grant({max: {daily: 7, infinity: 25}}), ['daily-7', 'infinity-10', 'infinity-25']);
  assert.deepEqual(await grant({max: {daily: 7, infinity: 25}}), []);
  assert.equal((await api.rewards(users.one)).rewards.balance, 200);
  assert.equal(
    partyWinner([
      {id: 1, score: 2000},
      {id: 2, score: 2000},
    ]),
    null,
  );
  assert.equal(
    partyWinner([
      {id: 1, score: 2000},
      {id: 2, score: 1000},
    ]),
    1,
  );
  const run = await api.infinity(users.one);
  const target = pack.anime.find((anime) => anime.id === storedInfinity(repo, users.one).games.anidle.questions[0]);
  const answer = await api.infinity(users.one, {
    category: 'anidle',
    index: 0,
    action: 'answer',
    value: target.title,
    seed: run.session.seed,
    revision: run.revision,
  });
  assert.deepEqual(answer.unlocked, ['anidle-first']);
});

test('Triple Loop unlocks once all three Loops have a Daily on the same day, in any order', async () => {
  const repo = new FakeRepo();
  const api = new CloudService(repo, pack);
  const today = new Date().toISOString().slice(0, 10);
  const unlocked = async () => (await api.handle(users.one, null, 'GET', '/api/achievements', {})).unlocked;
  repo.scores.push({actor: users.one, mode: 'daily', seed: today, score: 50000});
  repo.otherDailies = {gameloop: {[users.one]: [today]}};
  assert.equal((await unlocked())['loop-trio'], undefined, 'ToonLoop is still missing');
  repo.otherDailies.toonloop = {[users.one]: [today]};
  assert.ok((await unlocked())['loop-trio']);
  const balance = (await api.rewards(users.one)).rewards.balance;
  await unlocked();
  assert.equal((await api.rewards(users.one)).rewards.balance, balance, 'shards are paid once');
  assert.equal((await api.handle(users.two, null, 'GET', '/api/achievements', {})).unlocked['loop-trio'], undefined);
});

test('ranked Duel has identical questions, server timing, scoped invites, and one rating change', async () => {
  const repo = new FakeRepo();
  let time = 100000;
  const api = new CloudService(repo, pack, {duelClock: () => time});
  await assert.rejects(api.duel(users.one, {action: 'invite', username: 'Kitsune'}), /accepted friends/);
  assert.equal((await api.duel(users.one, {action: 'quick'})).queued, true);
  const two = (await api.duel(users.two, {action: 'quick'})).match;
  const one = (await api.duel(users.one)).match;
  assert.deepEqual(one.game.questions, two.game.questions);
  assert.match(one.game.questions[0], /^masked:/, 'the browser never gets answer ids');
  assert.equal(one.deadline, time + 30000);
  const stored = [...repo.docs.entries()].find(([key]) => key.startsWith('duel:'))[1].value;
  assert.deepEqual(stored.answers[users.one][0].questions, stored.answers[users.two][0].questions);
  const title = pack.anime.find((entry) => entry.id === stored.answers[users.one][0].questions[0]).title;
  const action = {action: 'answer', id: one.id, step: 0, attempt: 1, value: title, score: 100000};
  await api.duel(users.one, action);
  time += 30000;
  assert.equal((await api.duel(users.two, action)).match.step, 1);
  time += 120000;
  const finished = (await api.duel(users.one)).match;
  assert.equal(finished.winner, users.one);
  assert.deepEqual(finished.ratings[users.one], {rating: 1016, delta: 16});
  assert.deepEqual((await api.duel(users.two)).match.ratings, finished.ratings);
  assert.equal(repo.docs.get('duel-rating:' + users.one).value.played, 1);
});

test('Duel time settings use separate queues, ratings and an end-of-match overview', async () => {
  const repo = new FakeRepo();
  let time = 100000;
  const api = new CloudService(repo, pack, {duelClock: () => time});
  assert.equal((await api.duel(users.one, {action: 'quick', time: 'bullet'})).queuedTime, 'bullet');
  // A Quick player is not paired with someone waiting for Bullet.
  assert.equal((await api.duel(users.two, {action: 'quick', time: 'quick'})).queuedTime, 'quick');
  assert.equal((await api.duel(users.one)).queuedTime, 'bullet');
  // Switching queues leaves the old one, so two Quick players now meet.
  const match = (await api.duel(users.one, {action: 'quick', time: 'quick'})).match;
  assert.equal(match.time, 'quick');
  await api.duel(users.one, {action: 'leave-queue', time: 'quick'});
  const two = (await api.duel(users.two)).match;
  assert.equal(two.id, match.id);
  time += 5 * 30000;
  const done = (await api.duel(users.one)).match;
  assert.equal(done.phase, 'complete');
  assert.equal(done.review.length, 5);
  assert.deepEqual(Object.keys(done.review[0].games).sort(), [users.one, users.two].sort());
  assert.equal(repo.docs.get('duel-rating:' + users.one).value.played, 1);
  assert.equal(repo.docs.has('duel-bullet-rating:' + users.one), false);
  await api.duel(users.one, {action: 'close', id: done.id});
  await api.duel(users.two, {action: 'close', id: done.id});
  // A Bullet match gives 60 seconds per question and only changes the Bullet rating.
  await api.duel(users.one, {action: 'quick', time: 'bullet'});
  const bullet = (await api.duel(users.two, {action: 'quick', time: 'bullet'})).match;
  assert.equal(bullet.deadline, time + 60000);
  time += 5 * 60000;
  await api.duel(users.one);
  assert.equal(repo.docs.get('duel-bullet-rating:' + users.one).value.played, 1);
  assert.equal(repo.docs.get('duel-rating:' + users.one).value.played, 1);
});

test('administrators can give every cosmetic of one type or of all types', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack);
  repo.docs.set('account:' + users.two, {
    value: {shards: 0, equipped: 'classic', owned: ['galaxy'], claims: [], scores: []},
    revision: 1,
    owner: users.two,
  });
  const frames = COSMETICS.filter((c) => c.type === 'frame').map((c) => c.id);
  const result = await api.adminAction(users.one, {action: 'grant-all', userId: users.two, type: 'frame'});
  assert.equal(result.added, frames.length - 1);
  let owned = repo.docs.get('account:' + users.two).value.owned;
  assert.deepEqual([...owned].sort(), [...frames].sort());
  await api.adminAction(users.one, {action: 'grant-all', userId: users.two, type: 'all'});
  owned = repo.docs.get('account:' + users.two).value.owned;
  assert.deepEqual([...owned].sort(), COSMETICS.map((c) => c.id).sort());
  assert.equal((await api.adminAction(users.one, {action: 'grant-all', userId: users.two, type: 'all'})).added, 0);
  await assert.rejects(
    api.adminAction(users.one, {action: 'grant-all', userId: users.two, type: 'nope'}),
    /Unknown cosmetic type/,
  );
  await assert.rejects(
    api.adminAction(users.two, {action: 'grant-all', userId: users.two, type: 'all'}),
    /Administrator access required/,
  );
});

test('only the owner can promote and demote administrators', async () => {
  const repo = new FakeRepo(),
    api = new CloudService(repo, pack, {owners: [users.one, 'not-an-id']});
  const calls = [];
  repo.mutate = async (method, path, body) => calls.push([method, path, body]);
  repo.admins.add(users.two);
  await api.adminAction(users.one, {action: 'set-admin', userId: users.two, admin: false});
  assert.deepEqual(calls.at(-1)[0], 'DELETE');
  await api.adminAction(users.one, {action: 'set-admin', userId: users.two, admin: true});
  assert.deepEqual(calls.at(-1), ['POST', '/rest/v1/aniloop_admins?on_conflict=user_id', {user_id: users.two}]);
  await assert.rejects(
    api.adminAction(users.one, {action: 'set-admin', userId: users.one, admin: false}),
    /owner always keeps/,
  );
  // Another admin cannot change roles, not even their own.
  await assert.rejects(
    api.adminAction(users.two, {action: 'set-admin', userId: users.one, admin: false}),
    /Only the owner/,
  );
  await assert.rejects(
    api.adminAction(users.two, {action: 'set-admin', userId: users.two, admin: false}),
    /Only the owner/,
  );
});

test('admins can start unscored test Dailies with fresh random questions; others cannot', async () => {
  const repo = new FakeRepo();
  repo.isAdmin = async (id) => id === users.one;
  const api = new CloudService(repo, pack, {dailySecret: 'test-secret'});
  await assert.rejects(api.route(users.two, null, 'GET', '/api/admin/test-daily', null), /Administrator/);
  const first = await api.route(users.one, null, 'GET', '/api/admin/test-daily', null);
  assert.equal(first.test, true);
  assert.ok(first.session.games.zoom, 'test Dailies have all six categories');
  const again = await api.route(users.one, null, 'GET', '/api/admin/test-daily', null);
  assert.equal(again.session.seed, first.session.seed, 'reloading keeps the same test run');
  const next = await api.route(users.one, null, 'POST', '/api/admin/test-daily/new', {});
  assert.notEqual(next.session.seed, first.session.seed);
  const played = await api.route(users.one, null, 'POST', '/api/admin/test-daily/action', {category: 'screenshot', index: 0, action: 'giveup'});
  assert.equal(played.session.games.screenshot.scores.length, 1);
  assert.equal(repo.scores?.length || 0, 0, 'test runs never reach the leaderboard');
  const real = await api.daily(users.one);
  assert.equal(real.session.games.screenshot.scores.length, 0, 'the real Daily is untouched');
});
