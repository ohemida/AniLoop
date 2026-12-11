import {
  GameError,
  check,
  clone,
  today,
  timestamp,
  COSMETICS,
  recalculate,
  rewards,
  newAccount,
  normalizeSlots,
  makeRoom,
  roomView,
  roomAction,
  dailyAction,
} from './engine.js';
import {transaction} from './store.js';
import {Duels, ratingPrefix} from './duels.js';
import {releasedWrappedYear, runningWrappedYear, wrappedPeriod} from '../assets/wrapped.js';
import {Reminders} from './reminders.js';
import {Challenges} from './challenges.js';
import {challengeMode} from '../assets/themed-packs.js';
import {
  adjustedDailyStreak,
  dailyAdjustmentKey,
  dailyFreezeKey,
  activeFreezes,
  freezeExpiry,
  keptFreezes,
  emptyFreeze,
  infinityStreak,
  MAX_STREAK,
  previousDay,
  recordInfinityAnswer,
} from './streaks.js';
import freezeItem from '../assets/streak-freeze.json' with {type: 'json'};
import {fetchAniList, matchAniListIds} from './my-list.js';
import {dailyResult, dailyResultPrefix, summarizeDailyResults} from './daily-stats.js';
import {answerAchievement, grantAchievements, isPerfect, partyWinner, sameQuestions} from './achievements.js';
import {
  CATEGORIES,
  createSession,
  totalScore,
  ARCHIVE_START,
  animeIndex,
  canonicalAnimeId,
  sessionCategories,
  sessionMax,
} from '../core.js';
import {addZoomGame} from '../assets/zoom.js';
import {maskSession} from './mask.js';
import {mediaResponse, sealMediaLinks} from './media.js';

// Dailies from this day on have Zoom as a sixth category; earlier Dailies and their archive replays stay unchanged.
export const DAILY_ZOOM_START = '2026-12-05';
// The Infinity leaderboard restarts with six-category, server-scored rounds (see supabase/infinity_season.sql).
export const INFINITY_SEASON_START = '2026-12-05T00:00:00Z';

// AniLoop shares its Supabase project (and login) with GameLoop and ToonLoop.
const OTHER_LOOPS = ['gameloop', 'toonloop'];
const ALL_LOOPS = ['aniloop', ...OTHER_LOOPS];
const LOOP_TRIO = 'loop-trio';
const validId = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const cleanText = (value, max) =>
  String(value ?? '')
    .trim()
    .slice(0, max);
const dayDate = (value) => {
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? d : null;
};
const pairKey = (a, b) => [a, b].sort().join(':');
// Profile pictures: the owner always sees their own picture; everyone else only
// sees it after the safety filter (or an administrator) approved it.
const PICTURE_TYPES = {png: 'iVBORw0KGgo', jpeg: '/9j/', webp: 'UklGR'};
const BACKGROUND_MAX_BASE64 = 1_000_000;
const backgroundView = (b) => ({
  url: `data:image/${b.type};base64,${b.image}`,
  width: b.width,
  height: b.height,
  name: b.name,
  savedAt: b.savedAt,
});
const pictureUrl = (a) => (a?.picture ? `data:image/${a.pictureType || 'png'};base64,${a.picture}` : null);
const publicPicture = (a) => (a?.pictureStatus === 'approved' ? pictureUrl(a) : null);
const pictureStatus = (a) => (a?.picture ? a.pictureStatus || 'private' : null);
const FRAME_IDS = new Set(['classic', ...COSMETICS.filter((c) => c.type === 'frame').map((c) => c.id)]);
const LOOK_ID = /^[a-z][a-z0-9-]{1,23}$/;
export function normalizeLook(v) {
  if (!v || typeof v !== 'object' || !LOOK_ID.test(v.theme) || !LOOK_ID.test(v.background)) return null;
  const dim = Number(v.dim);
  return {
    theme: v.theme,
    background: v.background,
    dim: Number.isFinite(dim) ? Math.max(35, Math.min(90, Math.round(dim))) : 70,
    inGame: v.inGame === true,
    position: ['center', 'top', 'bottom'].includes(v.position) ? v.position : 'center',
    profileX: Number.isFinite(v.profileX) ? Math.max(0, Math.min(100, v.profileX)) : 50,
    profileY: Number.isFinite(v.profileY) ? Math.max(0, Math.min(100, v.profileY)) : 50,
    profileZoom: Number.isFinite(v.profileZoom) ? Math.max(1, Math.min(3, v.profileZoom)) : 1,
    bgZoom: Number.isFinite(v.bgZoom) ? Math.max(1, Math.min(3, v.bgZoom)) : 1,
    bgX: Number.isFinite(v.bgX) ? Math.max(0, Math.min(100, v.bgX)) : 50,
    bgY: Number.isFinite(v.bgY) ? Math.max(0, Math.min(100, v.bgY)) : 50,
    bgImageAt: Number.isSafeInteger(v.bgImageAt) && v.bgImageAt > 0 ? v.bgImageAt : 0,
    savedAt: Number.isSafeInteger(v.savedAt) && v.savedAt > 0 ? v.savedAt : 0,
  };
}
const frameOf = (a) => (FRAME_IDS.has(a?.equipped) ? a.equipped : 'classic');
// What other players see: approved picture, frame, title, name colour and banner.
const lookOf = (a) => {
  const slots = normalizeSlots(a?.slots);
  return {
    pictureUrl: publicPicture(a),
    frame: frameOf(a),
    title: slots.title,
    nameStyle: slots.name,
    banner: slots.banner,
  };
};
const DEFAULT_LOOK = {pictureUrl: null, frame: 'classic', title: 'title-rookie', nameStyle: null, banner: null};
const PICTURE_UPLOADS_PER_DAY = 10;
export class CloudService {
  constructor(repository, pack, options = {}) {
    this.repo = repository;
    this.pack = pack;
    this.duels = new Duels(repository, pack, options.duelClock);
    this.reminders = new Reminders(repository, options.reminders);
    this.challenges = new Challenges(repository, pack, options.challengeClock);
    this.dailySecret = options.dailySecret || '';
    this.dailyZoomStart = options.dailyZoomStart || DAILY_ZOOM_START;
    // Public address of this function; wsrv.nl fetches AniList images through it for blurred clues.
    this.publicUrl = options.publicUrl || '';
    this.moderateImage = options.moderateImage || null;
    this.aniListFetch = options.aniListFetch || fetch;
    this.moderationConfigured = options.moderationConfigured ?? !!this.moderateImage;
    // Owner accounts (by user id, never by username): only they can give or remove administrator access.
    this.owners = new Set((options.owners || []).filter(validId));
  }
  // The daily seed is an HMAC of the date with a server secret, so nobody can
  // compute today's questions without an account (no private-tab replays).
  async dailySeed(day) {
    check(this.dailySecret, 'The daily quiz is not configured on the server yet.', 503);
    const encoder = new TextEncoder(),
      key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(this.dailySecret),
        {name: 'HMAC', hash: 'SHA-256'},
        false,
        ['sign'],
      );
    const bytes = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(`aniloop-daily:${this.pack.key}:${day}`)),
    );
    return [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Archive: an earlier daily quiz (from the first daily on ARCHIVE_START up to yesterday) for practice. Its questions are no longer
  // secret once the day is over, so guests may play it too; nothing here touches scores or rewards.
  async dailyArchive(day) {
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(day || '') && !Number.isNaN(Date.parse(day));
    check(valid && day >= ARCHIVE_START && day < today(), 'Choose a day between the first daily and yesterday.');
    const {session, original} = await this.dailySet(day);
    session.seed = day;
    return {day, session, original};
  }
  async dailyStats(actor, day) {
    const currentDay = today();
    check(dayDate(day) && day >= ARCHIVE_START && day <= currentDay, 'Choose a valid Daily date.');
    if (day === currentDay) {
      const attempt = actor && (await this.repo.getRuntime('daily:' + actor))?.value;
      check(attempt?.day === day && attempt.scored, 'Finish today’s Daily to see its stats.', 403);
    }
    const key = 'daily-stats:' + day;
    const cached = (await this.repo.getRuntime(key))?.value;
    const now = timestamp();
    if (cached && now - cached.cachedAt < (cached.stats ? 300 : 30)) return {stats: cached.stats};
    const stats = summarizeDailyResults(await this.repo.dailyResults(dailyResultPrefix(day)));
    await this.repo.cacheRuntime(key, {cachedAt: now, stats});
    return {stats};
  }
  // Key for sealed media links; falls back to a fixed value only where no Daily secret exists (local tests).
  get mediaSecret() {
    return this.dailySecret || 'aniloop-local-media-key';
  }
  /** The browser's copy of a ranked session: unanswered questions are masked (see mask.js). */
  maskedSession(session, prefix, salt) {
    this.byId ??= animeIndex(this.pack);
    return maskSession(session, {byId: this.byId, prefix, salt});
  }
  async mediaResponse(token) {
    return mediaResponse(this.mediaSecret, token, this.fetcher || fetch, {publicUrl: this.publicUrl});
  }
  dailyView(record, account = null, earned = 0) {
    const finished = sessionCategories(record.session).every((c) => record.session.games[c.id].done);
    const {session, media} = this.maskedSession(record.session, 'daily', 'daily:' + record.day);
    return {
      day: record.day,
      session,
      maskedMedia: media,
      finished,
      score: totalScore(record.session),
      resetAt: new Date(Date.parse(record.day + 'T00:00:00Z') + 86400000).toISOString(),
      ...(account ? {rewards: rewards(account)} : {}),
      earned,
    };
  }
  // Each day's question set is stored the first time it is built ('daily-set:<day>'), so the daily, the admin
  // answers and the archive always show the questions everyone got, even after the anime pool is rebuilt.
  // A stored session is only usable if every anime and character it refers to is still in the current pool
  // (a rebuilt pool can merge films into their show or move a character to another entry).
  playableSession(session) {
    this.byId ??= animeIndex(this.pack);
    return (
      !!session?.games &&
      CATEGORIES.every((c) => session.games[c.id]) &&
      sessionCategories(session).every((c) => {
        const g = session.games[c.id];
        if (!g?.questions?.flat().every((id) => this.byId.has(id))) return false;
        return (
          c.id !== 'character' ||
          (g.characterRefs || []).every((refs, r) =>
            refs.every((ref, i) => this.byId.get(g.questions[r]?.[i])?.characters?.some((x) => x.id === ref)),
          )
        );
      })
    );
  }
  async dailySet(day, tx = null) {
    const key = 'daily-set:' + day,
      stored = tx ? await tx.get(key) : (await this.repo.getRuntime(key))?.value;
    if (this.playableSession(stored?.session))
      return {
        session: {...JSON.parse(JSON.stringify(stored.session)), packKey: this.pack.key},
        original: true,
        stored: true,
      };
    // Days before stored sets existed (or whose anime left the pool) are rebuilt from the seed and the current pool.
    const session = createSession('daily', day, await this.dailySeed(day), this.pack.anime, this.pack.key);
    if (day >= this.dailyZoomStart) addZoomGame(session, this.pack.anime);
    return {session, original: false, stored: false};
  }
  async daily(actor) {
    const day = today();
    return transaction(this.repo, actor, async (tx) => {
      const key = 'daily:' + actor;
      let record = await tx.get(key);
      if (!record || record.day !== day || record.packKey !== this.pack.key || !this.playableSession(record.session)) {
        const set = await this.dailySet(day, tx);
        if (!set.stored) await tx.put('daily-set:' + day, {day, session: set.session}, null);
        const session = JSON.parse(JSON.stringify(set.session));
        session.seed = day;
        // A same-day rebuild (outdated set) keeps the scored flag, so nobody gets a second scored attempt.
        record = {day, packKey: this.pack.key, session, scored: record?.day === day ? !!record.scored : false};
        await tx.put(key, record, actor);
      }
      return this.dailyView(record);
    });
  }
  async dailyAct(actor, payload, skipScore = false) {
    const day = today();
    try {
      return await transaction(this.repo, actor, async (tx) => {
        const key = 'daily:' + actor,
          record = await tx.get(key);
        check(
          record &&
            record.day === day &&
            (!payload?.day || payload.day === day) &&
            record.packKey === this.pack.key &&
            this.playableSession(record.session),
          'A new daily quiz has started. Reload to play it.',
          409,
        );
        dailyAction(record.session, payload?.category, payload || {}, this.pack);
        const metrics = answerAchievement(record.session, payload);
        let account = null,
          earned = 0,
          daily = 0;
        const categories = sessionCategories(record.session);
        if (!record.scored && categories.every((c) => record.session.games[c.id].done)) {
          record.scored = true;
          const score = totalScore(record.session);
          const breakdown = Object.fromEntries(
            categories.map((c) => [c.id, record.session.games[c.id].scores.reduce((a, b) => a + b, 0)]),
          );
          if (!skipScore) {
            tx.score = {mode: 'daily', seed: day, score, breakdown};
            await tx.put(dailyResultPrefix(day) + actor, dailyResult(record.session), actor);
          }
          const streak = await adjustedDailyStreak(this.repo, tx, actor, day, true);
          daily = streak.best;
          if (score === sessionMax(record.session)) metrics.perfect = 1;
          if (!skipScore && (await this.repo.loopDailies(actor, day, OTHER_LOOPS)).length === OTHER_LOOPS.length)
            metrics.loopTrio = 1;
          account = (await tx.get('account:' + actor)) || newAccount();
          if (!account.claims.some((c) => c.day === day)) {
            const streak = rewards(account).streak;
            earned = 100 + ((streak + 1) % 7 === 0 ? 50 : 0);
            account.shards += earned;
            account.claims.push({day, seed: day, amount: earned, score});
            await tx.put('account:' + actor, account, actor);
          }
        }
        const unlocked = await grantAchievements(tx, actor, {add: metrics, max: daily ? {daily} : {}}, account);
        await tx.put(key, record, actor);
        return {...this.dailyView(record, account, earned), unlocked};
      });
    } catch (error) {
      // A daily score submitted by an older client today already occupies the
      // leaderboard slot; finish the run without inserting a duplicate score.
      if (!skipScore && error?.status === 409 && /already exists/i.test(error.message))
        return this.dailyAct(actor, payload, true);
      throw error;
    }
  }
  async infinity(actor, data = null) {
    return transaction(this.repo, actor, async (tx) => {
      const key = 'infinity:' + actor;
      const saved = await tx.get(key);
      const record = saved ? {...saved} : {current: 0, best: 0, revision: 0};
      // Rounds include Zoom. The questions come from a seed that never leaves the server; the browser only
      // gets an unrelated round id, so it can't rebuild the round from the public pool. Only these rounds
      // ("ranked") are scored on the leaderboard.
      const makeSession = (number, old) => {
        const session = addZoomGame(
          createSession('infinity', number, crypto.randomUUID(), this.pack.anime, this.pack.key, old),
          this.pack.anime,
        );
        return {...session, seed: crypto.randomUUID(), ranked: true};
      };
      if (!this.playableSession(record.session) || record.session.packKey !== this.pack.key) {
        if (record.session) recordInfinityAnswer(record, false);
        record.session = makeSession(record.session?.number || 1);
        record.revision++;
      }
      // A round started before Zoom joined Infinity gets Zoom too. Its seed is public, so it stays unranked.
      const upgraded = !record.session.games.zoom && !!addZoomGame(record.session, this.pack.anime).games.zoom;
      let unlocked = [];
      if (data) {
        check(
          saved && data.seed === record.session.seed && data.revision === record.revision,
          'Infinity changed in another tab. Reload and try again.',
          409,
        );
        const {action, category} = data;
        if (['next-round', 'restart'].includes(action)) {
          const finished = sessionCategories(record.session).every(({id}) => record.session.games[id].done);
          check(finished === (action === 'next-round'), 'Infinity changed in another tab. Reload and try again.', 409);
          record.session = makeSession(record.session.number + Number(finished), record.session);
          if (!finished) recordInfinityAnswer(record, false);
        } else {
          dailyAction(record.session, category, data, this.pack);
          if (['answer', 'skip', 'giveup'].includes(action)) {
            const game = record.session.games[category];
            const answer = game.answers[game.index];
            const correct =
              action === 'answer' &&
              (category === 'character' ? answer?.entries.every((entry) => entry.character) : answer?.correct);
            recordInfinityAnswer(record, correct);
          }
          const add = answerAchievement(record.session, data);
          if (isPerfect(record.session)) add.perfect = 1;
          unlocked = await grantAchievements(tx, actor, {
            add,
            max: record.current >= 10 ? {infinity: record.best} : {},
          });
          // A finished ranked round goes on the leaderboard straight from the server's own record.
          const categories = sessionCategories(record.session);
          if (
            record.session.ranked &&
            record.scoredSeed !== record.session.seed &&
            categories.every(({id}) => record.session.games[id].done)
          ) {
            const breakdown = Object.fromEntries(
              categories.map(({id}) => [id, record.session.games[id].scores.reduce((a, b) => a + b, 0)]),
            );
            const score = totalScore(record.session);
            tx.score = {mode: 'infinity', seed: record.session.seed, score, breakdown};
            record.scoredSeed = record.session.seed;
            record.scored = {score, breakdown};
          }
        }
        record.revision++;
      }
      if (!saved || data || upgraded || saved.session?.seed !== record.session.seed) await tx.put(key, record, actor);
      const {revision} = record;
      const {session, media} = this.maskedSession(record.session, 'infinity', 'infinity:' + record.session.seed);
      return {session, maskedMedia: media, revision, streak: infinityStreak(record), unlocked};
    });
  }
  async accountStreaks(actor) {
    const [daily, infinity] = await Promise.all([
      transaction(this.repo, actor, (tx) => adjustedDailyStreak(this.repo, tx, actor, today())),
      this.repo.getRuntime('infinity:' + actor),
    ]);
    return {daily, infinity: infinityStreak(infinity?.value)};
  }
  // Public look of other players: equipped frame, and the picture only if approved.
  async looksFor(ids) {
    if (typeof this.repo.looks === 'function') {
      try {
        return new Map((await this.repo.looks(ids)).map((r) => [r.owner_id, lookOf(r)]));
      } catch {
        /* Fall back to individual records if the batch query is unavailable. */
      }
    }
    const rows = await Promise.all(
      [...new Set(ids)].map(async (id) => [id, (await this.repo.getRuntime('account:' + id))?.value]),
    );
    return new Map(rows.filter(([, a]) => a).map(([id, a]) => [id, lookOf(a)]));
  }
  async acceptedFriends(actor) {
    const index = await this.repo.getRuntime('friends:' + actor),
      ids = (index?.value?.ids || []).slice(0, 200);
    const rows = await Promise.all(ids.map((id) => this.repo.getRuntime('friend:' + pairKey(actor, id))));
    return [actor, ...ids.filter((id, i) => rows[i]?.value?.status === 'accepted')];
  }
  // Friends leaderboard: same ranking rules as the global board, limited to you and your accepted friends.
  async friendsLeaderboard(actor, mode, period) {
    check(!!actor, 'Sign in to see your friends leaderboard.', 401);
    const ids = await this.acceptedFriends(actor),
      since =
        period === 'all'
          ? null
          : period === 'week'
            ? new Date(Date.now() - 7 * 86400000).toISOString()
            : today() + 'T00:00:00Z';
    const from =
      mode === 'infinity' && (!since || Date.parse(since) < Date.parse(INFINITY_SEASON_START))
        ? INFINITY_SEASON_START
        : since;
    const [rows, profiles, looks] = await Promise.all([
      typeof this.repo.scoreRows === 'function' ? this.repo.scoreRows(ids, mode, from) : [],
      Promise.all(ids.map((id) => this.repo.profile(id))),
      this.looksFor(ids).catch(() => new Map()),
    ]);
    const stats = new Map();
    for (const r of rows) {
      const s = stats.get(r.user_id) || {best: -1, rounds: 0, first: r.created_at};
      s.rounds++;
      if (r.score > s.best) {
        s.best = r.score;
      }
      stats.set(r.user_id, s);
    }
    const names = new Map(profiles.filter(Boolean).map((p) => [p.id, p.username]));
    const entries = ids.map((id) => ({
      userId: id,
      username: names.get(id) || 'Player',
      score: stats.get(id)?.best ?? null,
      rounds: stats.get(id)?.rounds || 0,
      first: stats.get(id)?.first || '',
      isSelf: id === actor,
      ...(looks.get(id) || DEFAULT_LOOK),
    }));
    entries.sort(
      (a, b) =>
        (a.score === null) - (b.score === null) ||
        (b.score || 0) - (a.score || 0) ||
        b.rounds - a.rounds ||
        String(a.first).localeCompare(String(b.first)) ||
        a.username.localeCompare(b.username),
    );
    let rank = 0;
    return {
      scope: 'friends',
      entries: entries.map((e) => {
        const {first, ...rest} = e;
        return {...rest, rank: e.score === null ? null : ++rank};
      }),
    };
  }
  async ensureAccount(actor) {
    return transaction(this.repo, actor, async (tx) => {
      let account = await tx.get('account:' + actor);
      if (!account) {
        account = {shards: 0, equipped: 'classic', owned: [], scores: [], claims: [], picture: null};
        await tx.put('account:' + actor, account, actor);
      }
      return account;
    });
  }
  async ensureProfile(actor, metadata = {}) {
    let profile = await this.repo.profile(actor);
    if (profile) return profile;
    const username = cleanText(metadata.username, 24);
    check(/^[A-Za-z0-9_-]{3,24}$/.test(username), 'Choose a public username before continuing.');
    const result = await this.repo.request(
      '/rest/v1/rpc/aniloop_cloud_create_profile',
      {
        p_actor: actor,
        p_username: username,
        p_adult_confirmed: metadata.adultConfirmed === true,
        p_notice_version: metadata.noticeVersion,
      },
      this.repo.serviceSecret,
    );
    await this.ensureAccount(actor);
    return await this.repo.profile(actor);
  }
  async myList(actor, method, data) {
    const key = 'account:' + actor;
    const existing = (await this.repo.getRuntime(key))?.value?.myList || [];
    if (method === 'GET') {
      this.byId ??= animeIndex(this.pack);
      return {
        ids: [...new Set(existing.map((id) => canonicalAnimeId(this.pack, id)).filter((id) => this.byId.has(id)))],
      };
    }
    check(['import', 'clear'].includes(data.action), 'Choose an AniList import action.');
    const ids =
      data.action === 'clear'
        ? []
        : matchAniListIds(
            this.pack.anime,
            await fetchAniList(
              typeof data.username === 'string' ? data.username.trim() : data.username,
              this.aniListFetch,
            ),
          );
    return transaction(this.repo, actor, async (tx) => {
      const account = (await tx.get(key)) || newAccount();
      check(
        JSON.stringify(account.myList || []) === JSON.stringify(existing),
        'The saved list changed in another tab. Try again.',
        409,
      );
      if (ids.length) account.myList = ids;
      else delete account.myList;
      await tx.put(key, account, actor);
      return {ids};
    });
  }
  async current(actor, user) {
    if (!actor) return {user: null};
    const profile = await this.ensureProfile(actor, user?.user_metadata || {});
    const account = await this.ensureAccount(actor);
    const admin = await this.repo.isAdmin(actor);
    return {
      user: {
        id: actor,
        username: profile.username,
        email: user.email,
        provider: 'supabase',
        isAdmin: admin,
        hasPicture: !!account.picture,
        pictureUrl: pictureUrl(account),
        pictureStatus: pictureStatus(account),
        pictureCheck: account.picture && account.pictureStatus !== 'approved' ? account.pictureCheck || null : null,
        frame: frameOf(account),
        slots: normalizeSlots(account.slots),
        appearance: normalizeLook(account.appearance),
      },
    };
  }
  // Theme and backdrop follow the account, so they survive new devices, cleared storage and updates.
  async saveAppearance(actor, payload) {
    const look = normalizeLook({...payload, savedAt: Date.now()});
    check(look, 'Invalid appearance.');
    return transaction(this.repo, actor, async (tx) => {
      const a = (await tx.get('account:' + actor)) || newAccount();
      const previous = normalizeLook(a.appearance);
      if (previous && previous.savedAt >= look.savedAt) look.savedAt = previous.savedAt + 1;
      a.appearance = look;
      await tx.put('account:' + actor, a, actor);
      return {appearance: look};
    });
  }
  // Uploaded page background, kept private to its owner (never shown to other players), so it can
  // follow the account to other devices. Stored apart from the account row to keep that row small.
  async background(actor) {
    const b = (await this.repo.getRuntime('background:' + actor))?.value;
    return {background: b?.image ? backgroundView(b) : null};
  }
  async saveBackground(actor, payload) {
    if (payload.image === null)
      return transaction(this.repo, actor, async (tx) => {
        await tx.remove('background:' + actor);
        return {background: null};
      });
    const match =
        typeof payload.image === 'string'
          ? /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(payload.image)
          : null,
      width = Number(payload.width),
      height = Number(payload.height);
    check(
      match &&
        match[2].length <= BACKGROUND_MAX_BASE64 &&
        match[2].startsWith(PICTURE_TYPES[match[1]]) &&
        Number.isInteger(width) &&
        Number.isInteger(height) &&
        width >= 1 &&
        height >= 1 &&
        width <= 4096 &&
        height <= 4096,
      'The background could not be saved to your account. Try a smaller image.',
    );
    const value = {
      image: match[2],
      type: match[1],
      width,
      height,
      name: String(payload.name || 'Custom background').slice(0, 160),
      savedAt: Date.now(),
    };
    return transaction(this.repo, actor, async (tx) => {
      await tx.put('background:' + actor, value, actor);
      return {background: backgroundView(value)};
    });
  }
  // Raw yearly results for AniLoop Wrapped; the browser builds the recap from them.
  async wrapped(actor, requested) {
    const now = new Date();
    const year = Number(requested) || releasedWrappedYear(now);
    const preview = year === runningWrappedYear(now);
    check(
      Number.isInteger(year) && (year === releasedWrappedYear(now) || (preview && (await this.repo.isAdmin(actor)))),
      'This Wrapped is not available yet.',
      404,
    );
    const {from, to} = wrappedPeriod(year);
    const next = new Date(Date.parse(to + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
    const [rows, ...ratings] = await Promise.all([
      this.repo.wrappedRows(actor, from, next),
      ...['quick', 'bullet', 'long'].map((time) => this.repo.getRuntime(ratingPrefix(time) + actor)),
    ]);
    return {
      year,
      preview,
      rows: rows.map((r) => ({
        mode: r.mode,
        score: r.score,
        breakdown: r.breakdown,
        day: r.quiz_day || String(r.created_at).slice(0, 10),
      })),
      duel: Object.fromEntries(['quick', 'bullet', 'long'].map((time, i) => [time, ratings[i]?.value || null])),
    };
  }
  async duelLeaderboard(actor, time = 'quick') {
    let rows;
    if (time === 'bullet' || time === 'long') {
      const stored = (await this.repo.list(ratingPrefix(time), 1000))
        .filter((row) => row.owner_id && Number.isFinite(row.value?.rating))
        .sort((a, b) => b.value.rating - a.value.rating || (b.value.wins || 0) - (a.value.wins || 0))
        .slice(0, 100);
      const names = await this.repo.usernames(stored.map((row) => row.owner_id));
      rows = stored
        .filter((row) => names.has(row.owner_id))
        .map((row) => ({
          userId: row.owner_id,
          username: names.get(row.owner_id),
          score: row.value.rating,
          rounds: row.value.played,
          wins: row.value.wins,
        }));
    } else rows = await this.repo.request('/rest/v1/rpc/aniloop_duel_leaderboard', {});
    const looks = await this.looksFor(rows.map(({userId}) => userId));
    return {
      scope: 'global',
      entries: rows.map((row, i) => ({
        ...row,
        rank: i + 1,
        isSelf: row.userId === actor,
        ...DEFAULT_LOOK,
        ...looks.get(row.userId),
      })),
    };
  }
  async duel(actor, data = {}) {
    let opponent = null;
    if (data.action === 'invite') {
      check(typeof data.username === 'string' && data.username.trim().length <= 24, 'Enter a friend’s username.');
      opponent = await this.repo.findProfile(data.username.trim());
      const accepted = await this.acceptedFriends(actor);
      check(
        opponent && opponent.id !== actor && accepted.includes(opponent.id),
        'You can invite your accepted friends.',
        404,
      );
    }
    const result = await this.duels.play(actor, data, opponent);
    if (!result.match) return result;
    const looks = await this.looksFor(result.match.players.map(({id}) => id));
    result.match.players = result.match.players.map((p) => ({...p, ...DEFAULT_LOOK, ...looks.get(p.id)}));
    return result;
  }
  async leaderboard(q, actor = null) {
    if (q.get('mode') === 'duel') return this.duelLeaderboard(actor, q.get('time'));
    const challenge = challengeMode(q.get('mode'));
    if (challenge?.ranked) {
      const rows = await this.repo.request('/rest/v1/rpc/aniloop_challenge_leaderboard', {p_mode: challenge.id});
      const looks = await this.looksFor(rows.map(({userId}) => userId));
      return {
        scope: 'global',
        entries: rows.map((row, i) => ({
          ...row,
          rank: i + 1,
          isSelf: row.userId === actor,
          ...DEFAULT_LOOK,
          ...looks.get(row.userId),
        })),
      };
    }
    const mode = q.get('mode') || 'infinity',
      period = q.get('period') || 'all',
      scope = q.get('scope') || 'global';
    check(
      ['daily', 'infinity'].includes(mode) &&
        ['all', 'week', 'today'].includes(period) &&
        ['global', 'friends'].includes(scope),
      'Invalid leaderboard filter.',
    );
    if (scope === 'friends') return this.friendsLeaderboard(actor, mode, period);
    const rows = await this.repo.request('/rest/v1/rpc/aniloop_cloud_leaderboard', {p_mode: mode, p_period: period});
    const looks = rows.length
      ? await this.looksFor(rows.map((r) => r.userId).filter(validId)).catch(() => new Map())
      : new Map();
    return {
      scope: 'global',
      entries: rows.map((r, i) => ({
        ...r,
        rank: i + 1,
        ...DEFAULT_LOOK,
        ...(looks.get(r.userId) || {}),
        isSelf: r.userId === actor,
      })),
    };
  }
  async submit(actor, round) {
    // Infinity rounds on an account are scored by the server when they finish (see infinity()); rounds
    // built in the browser can't be checked against questions the server chose, so they don't count.
    if (round?.mode === 'infinity') {
      const record = (await this.repo.getRuntime('infinity:' + actor))?.value;
      check(
        record?.session?.ranked &&
          record.scored &&
          record.scoredSeed === record.session.seed &&
          round.seed === record.session.seed &&
          sessionCategories(record.session).every(({id}) => record.session.games[id].done),
        'Infinity rounds are saved automatically when you finish them while signed in.',
      );
      return record.scored;
    }
    const score = recalculate(round, this.pack);
    check(score.mode !== 'daily', 'Daily results are saved automatically when you finish the daily quiz.');
    const result = await transaction(this.repo, actor, async (tx) => {
      tx.score = {mode: score.mode, seed: score.seed, score: score.score, breakdown: score.breakdown};
      return {score: score.score, breakdown: score.breakdown};
    });
    return result;
  }
  async rewards(actor) {
    return {rewards: rewards(await this.ensureAccount(actor))};
  }
  // Rewards are normally granted automatically when the server-side daily is
  // finished; this endpoint only repairs a missed claim from that record.
  async claim(actor) {
    const day = today();
    return transaction(this.repo, actor, async (tx) => {
      const record = await tx.get('daily:' + actor);
      check(
        record?.day === day && sessionCategories(record.session).every((c) => record.session.games[c.id].done),
        'Complete today’s daily quiz to earn a daily reward.',
      );
      const a = (await tx.get('account:' + actor)) || newAccount();
      check(!a.claims.some((c) => c.day === day), 'This daily reward has already been claimed.', 409);
      const score = totalScore(record.session),
        streak = rewards(a).streak,
        amount = 100 + ((streak + 1) % 7 === 0 ? 50 : 0);
      a.shards += amount;
      a.claims.push({day, seed: day, amount, score});
      await tx.put('account:' + actor, a, actor);
      return {earned: amount, rewards: rewards(a)};
    });
  }
  async cosmetic(actor, item, equip) {
    if (item === freezeItem.id) {
      check(!equip, 'Streak freezes are used automatically.');
      return transaction(this.repo, actor, async (tx) => {
        const key = dailyFreezeKey(actor);
        const [account, saved] = await Promise.all([tx.get('account:' + actor), tx.get(key)]);
        const a = account || newAccount();
        const freeze = saved || emptyFreeze();
        const active = activeFreezes(freeze, today());
        check(active.length < freezeItem.cap, 'You can hold at most two streak freezes.', 409);
        check(a.shards >= freezeItem.price, 'Not enough Loop Shards.');
        a.shards -= freezeItem.price;
        // Keep a freeze that expired today but may still cover yesterday; the next streak check uses or drops it.
        const boughtOn = [...keptFreezes(freeze, today()), today()];
        await tx.put(key, {...freeze, owned: boughtOn.length, boughtOn}, actor);
        await tx.put('account:' + actor, a, actor);
        const usable = [...active, today()];
        return {rewards: rewards(a), freeze: {owned: usable.length, expires: usable.map(freezeExpiry)}};
      });
    }
    const def = COSMETICS.find((c) => c.id === item),
      clear = typeof item === 'string' ? /^(title|name|banner|effect)-none$/.exec(item) : null;
    check(typeof item === 'string' && (item === 'classic' || def || (equip && clear)), 'Unknown cosmetic.');
    return transaction(this.repo, actor, async (tx) => {
      const a = (await tx.get('account:' + actor)) || newAccount();
      a.slots = normalizeSlots(a.slots);
      const wear = (d) => {
        if (d.type === 'frame') a.equipped = d.id;
        else a.slots[d.type] = d.id;
      };
      if (equip) {
        if (item === 'classic') a.equipped = 'classic';
        else if (clear) a.slots[clear[1]] = clear[1] === 'title' ? 'title-rookie' : null;
        else {
          check(item === 'title-rookie' || a.owned.includes(item), 'Unlock that item before equipping it.');
          wear(def);
        }
      } else {
        check(def && item !== 'title-rookie', 'You already own that item.', 409);
        check(!a.owned.includes(item), 'You already own that item.', 409);
        check(a.shards >= def.price, 'Not enough Loop Shards.');
        a.shards -= def.price;
        a.owned.push(item);
        wear(def);
      }
      await tx.put('account:' + actor, a, actor);
      return {rewards: rewards(a)};
    });
  }
  async friendChange(actor, action, payload) {
    check(['request', 'accept', 'decline', 'cancel', 'remove'].includes(action), 'Unknown friend action.');
    if (action === 'request') {
      const name = cleanText(payload.username, 24);
      check(/^[A-Za-z0-9_-]{3,24}$/.test(name), 'Enter an exact AniLoop username.');
      const target = await this.repo.findProfile(name);
      check(target, 'No player has that username.', 404);
      check(target.id !== actor, 'Choose another player to add as a friend.');
      return transaction(this.repo, actor, async (tx) => {
        const ids = pairKey(actor, target.id),
          key = 'friend:' + ids,
          indexA = 'friends:' + actor,
          indexB = 'friends:' + target.id;
        const [row, a, b] = await Promise.all([tx.get(key), tx.get(indexA), tx.get(indexB)]);
        check(
          !row,
          row?.status === 'accepted'
            ? 'You are already friends.'
            : 'A friend request is already pending. Check your requests.',
          409,
        );
        check(
          (a?.ids?.length || 0) < 200 && (b?.ids?.length || 0) < 200,
          'The friend list or request limit has been reached.',
          409,
        );
        await tx.put(key, {
          members: [actor, target.id].sort(),
          requestedBy: actor,
          status: 'pending',
          created: timestamp(),
        });
        await tx.put(indexA, {ids: [...(a?.ids || []), target.id]}, actor);
        await tx.put(indexB, {ids: [...(b?.ids || []), actor]}, target.id);
        return {ok: true};
      });
    }
    const other = payload.userId;
    check(validId(other) && other !== actor, 'Choose another player.');
    const key = 'friend:' + pairKey(actor, other);
    return transaction(this.repo, actor, async (tx) => {
      const row = await tx.get(key);
      check(row, 'This friend request or friendship no longer exists.', 404);
      if (action === 'accept' || action === 'decline')
        check(
          row.status === 'pending' && row.requestedBy !== actor,
          'Only the recipient can ' + action + ' a pending request.',
          403,
        );
      if (action === 'cancel')
        check(
          row.status === 'pending' && row.requestedBy === actor,
          'Only the sender can cancel a pending request.',
          403,
        );
      if (action === 'remove') check(row.status === 'accepted', 'This player is not on your friend list.', 409);
      if (action === 'accept') {
        row.status = 'accepted';
        row.accepted = timestamp();
        await tx.put(key, row);
      } else {
        await tx.remove(key);
        for (const id of [actor, other]) {
          const index = await tx.get('friends:' + id);
          await tx.put(
            'friends:' + id,
            {ids: (index?.ids || []).filter((x) => x !== (id === actor ? other : actor))},
            id,
          );
        }
      }
      return {ok: true};
    });
  }
  async friends(actor, dayValue) {
    const day = dayValue || today(),
      date = dayDate(day);
    check(
      date && date.getTime() >= Date.now() - 366 * 86400000 && date.getTime() <= Date.now() + 86400000,
      'Choose a valid quiz date within the past year.',
    );
    const index = await this.repo.getRuntime('friends:' + actor);
    const ids = [actor, ...(index?.value?.ids || [])].slice(0, 201);
    const rows = await Promise.all(
      ids.map(async (id) => ({id, row: await this.repo.getRuntime('friend:' + pairKey(actor, id))})),
    );
    const accepted = rows.filter((x) => x.id === actor || x.row?.value?.status === 'accepted').map((x) => x.id);
    const profiles = await Promise.all(ids.map((id) => this.repo.profile(id)));
    const names = new Map(profiles.filter(Boolean).map((p) => [p.id, p.username]));
    const scores = await this.repo.request('/rest/v1/rpc/aniloop_cloud_friend_scores', {p_ids: accepted, p_day: day});
    const result = new Map(scores.map((x) => [x.id, x]));
    const days = Array.from({length: 7}, (_, i) => {
      const d = new Date(date);
      d.setUTCDate(d.getUTCDate() - 6 + i);
      return d.toISOString().slice(0, 10);
    });
    const incomingIds = rows
      .filter((x) => x.id !== actor && x.row?.value?.status === 'pending' && x.row.value.requestedBy !== actor)
      .map((x) => x.id);
    const [looks, own] = await Promise.all([
      this.looksFor(ids.filter((id) => id !== actor)).catch(() => new Map()),
      this.repo.getRuntime('account:' + actor),
    ]);
    looks.set(actor, {...lookOf(own?.value), pictureUrl: pictureUrl(own?.value)});
    const look = (id) => looks.get(id) || DEFAULT_LOOK;
    const incoming = [],
      outgoing = [];
    for (const x of rows) {
      if (x.id === actor || x.row?.value?.status !== 'pending') continue;
      const mine = x.row.value.requestedBy === actor,
        p = {userId: x.id, username: names.get(x.id) || 'Player', ...look(x.id)};
      (mine ? outgoing : incoming).push(p);
    }
    const players = accepted.map((id) => {
      const p = result.get(id) || {};
      const record = (p.daily || []).find((r) => r.day === day);
      const dailyMap = new Map((p.daily || []).map((r) => [r.day, r]));
      return {
        userId: id,
        username: names.get(id) || 'Player',
        isSelf: id === actor,
        ...look(id),
        dailyScore: record?.score ?? null,
        breakdown: record?.breakdown ?? null,
        bestInfinity: p.bestInfinity ?? null,
        infinityRounds: p.infinityRounds || 0,
        history: days.map((d) => ({day: d, score: dailyMap.get(d)?.score ?? null})),
      };
    });
    players.sort(
      (a, b) =>
        (a.dailyScore === null) - (b.dailyScore === null) ||
        (b.dailyScore || 0) - (a.dailyScore || 0) ||
        a.username.localeCompare(b.username),
    );
    return {day, days, incoming, outgoing, players, friendCount: players.filter((p) => !p.isSelf).length};
  }
  async createRoom(actor, user, mode) {
    check(['party', 'coop'].includes(mode), 'Choose Party or Co-op Infinity.');
    for (let i = 0; i < 5; i++) {
      const code = Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[01]/g, 'A');
      try {
        return await transaction(this.repo, actor, async (tx) => {
          check(!(await tx.get('membership:' + actor)), 'Leave your current room first.', 409);
          const room = makeRoom(code, {id: actor, username: user.username}, mode);
          await tx.put('room:' + code, room, null);
          await tx.put('membership:' + actor, {code}, actor);
          return {room: roomView(room, actor)};
        });
      } catch (e) {
        if (e.status !== 409 || e.message === 'Leave your current room first.') throw e;
      }
    }
    throw new GameError('Could not create a room. Try again.', 503);
  }
  async joinRoom(actor, user, code) {
    code = cleanText(code, 6).toUpperCase();
    check(/^[A-Z2-9]{6}$/.test(code), 'Enter a valid six-character room code.');
    return transaction(this.repo, actor, async (tx) => {
      check(!(await tx.get('membership:' + actor)), 'Leave your current room first.', 409);
      const room = await tx.get('room:' + code);
      check(room && room.updated + 86400 > timestamp(), 'Room not found or expired.', 404);
      check(room.state.phase === 'lobby' && room.members.length < 8, 'This room is full or has already started.', 409);
      room.members.push({id: actor, username: user.username, joined: timestamp()});
      room.revision++;
      room.updated = timestamp();
      await tx.put('room:' + code, room, null);
      await tx.put('membership:' + actor, {code}, actor);
      return {room: roomView(room, actor)};
    });
  }
  async roomLooks(result, actor) {
    if (!result?.room) return result;
    const players = result.room.players,
      looks = await this.looksFor(players.map((p) => p.id)).catch(() => new Map());
    const own = await this.repo.getRuntime('account:' + actor);
    result.room.players = players.map((p) => ({
      ...p,
      ...(looks.get(p.id) || DEFAULT_LOOK),
      ...(p.id === actor ? {pictureUrl: pictureUrl(own?.value)} : {}),
    }));
    return result;
  }
  async roomCurrent(actor) {
    const m = await this.repo.getRuntime('membership:' + actor);
    if (!m?.value) return {room: null};
    const r = await this.repo.getRuntime('room:' + m.value.code);
    return {room: r?.value ? roomView(r.value, actor) : null};
  }
  async roomGet(actor, code) {
    const row = await this.repo.getRuntime('room:' + cleanText(code, 6).toUpperCase());
    check(row?.value && row.value.updated + 86400 > timestamp(), 'Room not found or expired.', 404);
    return {room: roomView(row.value, actor)};
  }
  async roomMutate(actor, code, data) {
    code = cleanText(code, 6).toUpperCase();
    return transaction(this.repo, actor, async (tx) => {
      const room = await tx.get('room:' + code);
      check(room && room.updated + 86400 > timestamp(), 'Room not found or expired.', 404);
      const playing = room.state.phase === 'playing';
      roomAction(room, actor, data, this.pack);
      if (room.mode === 'party' && playing && room.state.phase === 'complete') {
        const winner = partyWinner(roomView(room, actor).players);
        if (winner) await grantAchievements(tx, winner, {add: {partyWin: 1}});
      }
      if (!room.members.some((m) => m.id === actor)) await tx.remove('membership:' + actor);
      else await tx.put('membership:' + actor, {code}, actor);
      if (!room.members.length) await tx.remove('room:' + code);
      else await tx.put('room:' + code, room, null);
      return {room: room.members.some((m) => m.id === actor) ? roomView(room, actor) : null};
    });
  }
  async picture(actor, payload) {
    const raw = payload?.image,
      saved = (a) => ({
        hasPicture: !!a.picture,
        pictureUrl: pictureUrl(a),
        pictureStatus: pictureStatus(a),
        pictureCheck: a.pictureStatus === 'approved' ? null : a.pictureCheck || null,
      });
    if (payload?.share === true) return this.sharePicture(actor, saved);
    if (raw === null)
      return transaction(this.repo, actor, async (tx) => {
        const a = (await tx.get('account:' + actor)) || newAccount();
        Object.assign(a, {picture: null, pictureType: null, pictureStatus: null});
        await tx.put('account:' + actor, a, actor);
        return saved(a);
      });
    const match =
      typeof raw === 'string' ? /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw) : null;
    check(
      match && match[2].length <= 470_000 && match[2].startsWith(PICTURE_TYPES[match[1]]),
      'The prepared profile picture could not be saved. Choose a PNG, JPEG or WebP image up to 8 MB.',
    );
    const day = today(),
      current = (await this.repo.getRuntime('account:' + actor))?.value,
      uploads = current?.pictureUploads?.day === day ? current.pictureUploads.count : 0;
    check(
      uploads < PICTURE_UPLOADS_PER_DAY,
      'You changed your profile picture too often today. Try again tomorrow.',
      429,
    );
    if (payload.manualReview === true)
      return transaction(this.repo, actor, async (tx) => {
        const a = (await tx.get('account:' + actor)) || newAccount(),
          count = a.pictureUploads?.day === day ? a.pictureUploads.count : 0;
        check(
          count < PICTURE_UPLOADS_PER_DAY,
          'You changed your profile picture too often today. Try again tomorrow.',
          429,
        );
        a.pictureUploads = {day, count: count + 1};
        await tx.put('account:' + actor, a, actor);
        await tx.put(
          'picture-review:' + actor,
          {id: crypto.randomUUID(), picture: match[2], pictureType: match[1], submitted: timestamp()},
          actor,
        );
        return {submitted: true};
      });
    // Safety filter (nudity, sexual content, graphic violence, self-harm). If no
    // filter is configured or it is unreachable, fail closed: the picture stays
    // visible only to its owner until an administrator approves it.
    const verdict = await this.checkPicture(raw);
    if (verdict.status === 'rejected') {
      await transaction(this.repo, actor, async (tx) => {
        const a = (await tx.get('account:' + actor)) || newAccount();
        a.pictureUploads = {day, count: uploads + 1};
        await tx.put('account:' + actor, a, actor);
      });
      throw new GameError(
        'This picture was blocked by the safety filter. Profile pictures must not show nudity, sexual content, graphic violence or self-harm.',
        422,
      );
    }
    return transaction(this.repo, actor, async (tx) => {
      const a = (await tx.get('account:' + actor)) || newAccount();
      Object.assign(a, {
        picture: match[2],
        pictureType: match[1],
        pictureStatus: verdict.status === 'approved' ? 'approved' : 'pending',
        pictureCheck: verdict.reason || null,
        pictureChecked: timestamp(),
        pictureUploads: {day, count: uploads + 1},
      });
      await tx.put('account:' + actor, a, actor);
      return saved(a);
    });
  }
  async checkPicture(dataUrl) {
    if (!this.moderateImage) return {status: 'pending', reason: 'not-configured'};
    try {
      return (await this.moderateImage(dataUrl)) || {status: 'pending', reason: 'unreachable'};
    } catch {
      return {status: 'pending', reason: 'unreachable'};
    }
  }
  // Share an already stored picture (uploaded while pictures were private) or retry a failed check.
  async sharePicture(actor, saved) {
    const day = today(),
      current = (await this.repo.getRuntime('account:' + actor))?.value;
    check(current?.picture, 'Upload a profile picture first.', 404);
    if (current.pictureStatus === 'approved') return saved(current);
    const uploads = current.pictureUploads?.day === day ? current.pictureUploads.count : 0;
    check(
      uploads < PICTURE_UPLOADS_PER_DAY,
      'You checked your profile picture too often today. Try again tomorrow.',
      429,
    );
    const verdict = await this.checkPicture(pictureUrl(current));
    const result = await transaction(this.repo, actor, async (tx) => {
      const a = (await tx.get('account:' + actor)) || newAccount();
      check(a.picture === current.picture, 'Your picture changed meanwhile. Try again.', 409);
      a.pictureUploads = {day, count: uploads + 1};
      a.pictureChecked = timestamp();
      if (verdict.status === 'rejected')
        Object.assign(a, {picture: null, pictureType: null, pictureStatus: null, pictureCheck: null});
      else
        Object.assign(a, {
          pictureStatus: verdict.status === 'approved' ? 'approved' : 'pending',
          pictureCheck: verdict.reason || null,
        });
      await tx.put('account:' + actor, a, actor);
      return saved(a);
    });
    if (verdict.status === 'rejected')
      throw new GameError(
        'This picture was blocked by the safety filter and has been removed. Profile pictures must not show nudity, sexual content, graphic violence or self-harm.',
        422,
      );
    return result;
  }
  async exportAccount(actor, jwt) {
    const data = await this.repo.request('/rest/v1/rpc/aniloop_export_own_account', {}, jwt);
    const own = await this.repo.getRuntime('account:' + actor);
    const rows = await this.repo.request(
      '/rest/v1/aniloop_runtime?' + new URLSearchParams({owner_id: 'eq.' + actor, select: 'key,value,revision'}),
    );
    return {
      cloud: data,
      privateData: {account: own?.value || null, records: rows.filter((r) => r.key !== 'account:' + actor)},
    };
  }
  async deleteAccount(actor, jwt) {
    // 'aniloop' when the shared Loop login stays for GameLoop/ToonLoop, 'all' when it was deleted too.
    const scope = await this.repo.request('/rest/v1/rpc/aniloop_delete_own_account', {}, jwt);
    return {ok: true, scope: scope === 'aniloop' ? 'aniloop' : 'all'};
  }
  async save(actor, payload, readOnly) {
    const key = 'save:' + actor;
    if (readOnly) {
      const row = await this.repo.getRuntime(key);
      return {state: row?.value?.state || null, savedAt: row?.value?.savedAt || 0};
    }
    const value = payload?.state;
    check(value && typeof value === 'object' && !Array.isArray(value) && value.version === 1, 'Invalid save data.');
    const encoded = JSON.stringify(value);
    check(encoded.length <= 500_000, 'Cloud saves are limited to 500 KB.');
    return transaction(this.repo, actor, async (tx) => {
      await tx.put(key, {state: value, savedAt: timestamp() * 1000}, actor);
      return {savedAt: timestamp() * 1000};
    });
  }
  async handle(actor, user, method, path, payload, jwt) {
    // Views mark sealed media with placeholders; they become /media/<token> links just before sending.
    return sealMediaLinks(this.mediaSecret, await this.route(actor, user, method, path, payload, jwt));
  }
  async route(actor, user, method, path, payload, jwt) {
    const route = path.split('?')[0],
      query = new URLSearchParams(path.split('?')[1] || '');
    if (route === '/api/config') return {supabaseEnabled: true, gameDataStorage: 'supabase'};
    if (route === '/api/leaderboard') return this.leaderboard(query, actor);
    if (route === '/api/daily/archive') return this.dailyArchive(query.get('day'));
    if (route === '/api/daily/stats') return this.dailyStats(actor, query.get('day'));
    if (route === '/api/account' && !actor) return {user: null};
    if (route === '/api/bugs') throw new GameError('Bug report intake is not configured yet.', 503);
    if (route === '/api/hints')
      throw new GameError(
        'This clip has no preprocessed protected hint asset configured in Supabase Storage yet.',
        503,
      );
    check(!!actor, 'Sign in to continue.', 401);
    if (route === '/api/account') return this.current(actor, user);
    if (route === '/api/account/save') return this.save(actor, payload, method === 'GET');
    if (route === '/api/account/export') return this.exportAccount(actor, jwt);
    if (route === '/api/account/delete') return this.deleteAccount(actor, jwt);
    if (route === '/api/account/picture') {
      if (method !== 'GET') return this.picture(actor, payload);
      const a = await this.ensureAccount(actor);
      return {pictureUrl: pictureUrl(a), pictureStatus: pictureStatus(a)};
    }
    if (route === '/api/streaks') return this.accountStreaks(actor);
    if (route === '/api/wrapped') return this.wrapped(actor, query.get('year'));
    if (route === '/api/reminders')
      return method === 'GET' ? {publicKey: this.reminders.publicKey} : this.reminders.change(actor, payload);
    if (route === '/api/duel') return this.duel(actor);
    if (route === '/api/challenge') return this.challenges.play(actor);
    if (route === '/api/challenge/action') return this.challenges.play(actor, payload);
    if (route === '/api/duel/action') return this.duel(actor, payload);
    if (route === '/api/my-list') return this.myList(actor, method, payload);
    if (route === '/api/achievements') {
      let account = await this.ensureAccount(actor);
      // The Triple Loop badge can also be earned when AniLoop was not the last Daily of the day.
      if (!account.achievements?.unlocked?.[LOOP_TRIO]) {
        const day = today(),
          yesterday = new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
        for (const candidate of [day, yesterday])
          if ((await this.repo.loopDailies(actor, candidate, ALL_LOOPS)).length === ALL_LOOPS.length) {
            await transaction(this.repo, actor, (tx) => grantAchievements(tx, actor, {add: {loopTrio: 1}}));
            account = await this.ensureAccount(actor);
            break;
          }
      }
      return {unlocked: account.achievements?.unlocked || {}};
    }
    if (route === '/api/achievements/archive') {
      const {day, round} = payload;
      const expected = await this.dailyArchive(day);
      check(sameQuestions(round, expected.session), 'This result does not match that Archive quiz.');
      recalculate({...round, mode: 'infinity'}, this.pack);
      const unlocked = await transaction(this.repo, actor, (tx) => grantAchievements(tx, actor, {archiveDay: day}));
      return {unlocked};
    }
    if (route === '/api/infinity') return this.infinity(actor);
    if (route === '/api/infinity/action') return this.infinity(actor, payload);
    if (route === '/api/daily') return this.daily(actor);
    if (route === '/api/daily/action') return this.dailyAct(actor, payload);
    if (route === '/api/scores') return this.submit(actor, payload.round);
    if (route === '/api/appearance/background')
      return method === 'GET' ? this.background(actor) : this.saveBackground(actor, payload || {});
    if (route === '/api/appearance') return this.saveAppearance(actor, payload || {});
    if (route === '/api/rewards') return this.rewards(actor);
    if (route === '/api/rewards/claim') return this.claim(actor);
    if (route === '/api/rewards/buy' || route === '/api/rewards/equip')
      return this.cosmetic(actor, payload.item, route.endsWith('/equip'));
    if (route === '/api/friends' && method === 'GET') return this.friends(actor, query.get('day'));
    if (route.startsWith('/api/friends/')) return this.friendChange(actor, route.split('/').at(-1), payload);
    if (route === '/api/rooms/current') return this.roomLooks(await this.roomCurrent(actor), actor);
    if (route === '/api/rooms/view') return this.roomLooks(await this.roomGet(actor, query.get('code')), actor);
    if (route === '/api/rooms/create')
      return this.roomLooks(await this.createRoom(actor, await this.repo.profile(actor), payload.mode), actor);
    if (route === '/api/rooms/join')
      return this.roomLooks(await this.joinRoom(actor, await this.repo.profile(actor), payload.code), actor);
    if (route === '/api/rooms/action')
      return this.roomLooks(await this.roomMutate(actor, payload.code, payload), actor);
    if (route === '/api/admin') return this.adminSummary(actor, query.get('q') || '');
    if (route === '/api/admin/daily') return this.adminDailyAnswers(actor);
    if (route === '/api/admin/test-daily') return this.adminTestDaily(actor);
    if (route === '/api/admin/test-daily/new') return this.adminTestDaily(actor, {new: true});
    if (route === '/api/admin/test-daily/action') return this.adminTestDaily(actor, {...(payload || {}), new: false});
    if (route === '/api/admin/action') return this.adminAction(actor, payload);
    throw new GameError('Unknown endpoint.', 404);
  }
  // Today's daily answers for administrators (same questions for every player).
  // Admin test Daily: a fresh Daily-format run from a random seed, masked and graded on the server like the
  // real one, but never scored, rewarded or counted for streaks. "new" replaces it with another random run.
  async adminTestDaily(actor, action = null) {
    check(await this.repo.isAdmin(actor), 'Administrator access required.', 403);
    return transaction(this.repo, actor, async (tx) => {
      const key = 'daily-test:' + actor;
      let record = await tx.get(key);
      if (action?.new || !record || record.packKey !== this.pack.key || !this.playableSession(record.session)) {
        const seed = 'test-' + crypto.randomUUID();
        const session = createSession('daily', 'Test', seed, this.pack.anime, this.pack.key);
        addZoomGame(session, this.pack.anime);
        record = {day: today(), packKey: this.pack.key, session};
        await tx.put(key, record, actor);
      } else if (action) {
        dailyAction(record.session, action.category, action, this.pack);
        await tx.put(key, record, actor);
      }
      const finished = sessionCategories(record.session).every((c) => record.session.games[c.id].done);
      const {session, media} = this.maskedSession(record.session, 'daily', 'daily-test:' + record.session.seed);
      return {day: record.day, session, maskedMedia: media, finished, score: totalScore(record.session), test: true, earned: 0};
    });
  }
  async adminDailyAnswers(actor) {
    check(await this.repo.isAdmin(actor), 'Administrator access required.', 403);
    const day = today(),
      {session} = await this.dailySet(day),
      byId = animeIndex(this.pack);
    const title = (a) => (a ? a.englishTitle || a.alternativeTitle || a.title : 'Unknown anime'),
      song = (m) => (m ? [m.song, m.artist].filter(Boolean).join(' – ') : '');
    // Game order (Screenshots, Characters, Openings, Endings, Anidle); the database does not keep key order.
    const categories = sessionCategories(session)
      .map((c) => [c.id, session.games[c.id]])
      .map(([id, g]) => ({
        id,
        rounds: g.questions.map((q, r) => {
          const level = g.levels?.[r] || null;
          if (id === 'character')
            return {
              level,
              characters: q.map((animeId, i) => {
                const a = byId.get(animeId),
                  ref = g.characterRefs?.[r]?.[i],
                  c = (a?.characters || []).find((x) => String(x.id) === String(ref));
                return {
                  name: c?.name || a?.character || 'Unknown',
                  anime: title(a),
                  image: c?.image || a?.characterImage || null,
                };
              }),
            };
          const a = byId.get(q);
          return {
            level,
            anime: title(a),
            original: a?.title || '',
            year: a?.year || null,
            detail:
              id === 'opening' || id === 'ending'
                ? song(a?.[id])
                : id === 'anidle'
                  ? [a?.studio, a?.year].filter(Boolean).join(' · ')
                  : '',
            image: id === 'screenshot' ? a?.screenshots?.[0] || null : a?.cover || null,
          };
        }),
      }));
    return {day, categories};
  }
  async adminSummary(actor, search = '') {
    check(await this.repo.isAdmin(actor), 'Administrator access required.', 403);
    const q = cleanText(search, 24).replace(/[^A-Za-z0-9_-]/g, '');
    const profileQuery = new URLSearchParams({
      select: 'id,username,created_at',
      order: q ? 'username.asc' : 'created_at.desc',
      limit: '100',
    });
    if (q) profileQuery.set('username', 'ilike.*' + q + '*');
    const [profiles, admins, reports] = await Promise.all([
      this.repo.request('/rest/v1/aniloop_profiles?' + profileQuery),
      this.repo.request('/rest/v1/aniloop_admins?select=user_id'),
      this.repo.list('report:', 100),
    ]);
    const ids = profiles.map((p) => p.id),
      [wallets, briefs, scores] = await Promise.all([
        ids.length
          ? this.repo.request(
              '/rest/v1/aniloop_wallets?' +
                new URLSearchParams({user_id: 'in.(' + ids.join(',') + ')', select: 'user_id,shards'}),
            )
          : [],
        typeof this.repo.accountBriefs === 'function' ? this.repo.accountBriefs(ids).catch(() => []) : [],
        typeof this.repo.bestScores === 'function' ? this.repo.bestScores(ids).catch(() => []) : [],
      ]);
    const balance = new Map(wallets.map((x) => [x.user_id, x.shards])),
      brief = new Map(briefs.map((b) => [b.owner_id, b])),
      best = (id, mode) => scores.find((s) => s.user_id === id && s.mode === mode)?.score ?? null;
    return {
      accountCount: profiles.length,
      moderation: this.moderationConfigured ? 'configured' : 'not-configured',
      isOwner: this.owners.has(actor),
      ownerConfigured: this.owners.size > 0,
      cosmetics: COSMETICS.map((c) => c.id),
      cosmeticTypes: Object.fromEntries(COSMETICS.map((c) => [c.id, c.type])),
      players: profiles.map((p) => {
        const b = brief.get(p.id) || {};
        return {
          id: p.id,
          username: p.username,
          created: p.created_at || null,
          shards: balance.get(p.id) || 0,
          role: admins.some((a) => a.user_id === p.id) ? 'admin' : 'none',
          isSelf: p.id === actor,
          isOwner: this.owners.has(p.id),
          pictureStatus: b.hasPicture ? b.pictureStatus || 'private' : null,
          ...lookOf(b),
          owned: Array.isArray(b.owned) ? b.owned : [],
          bestInfinity: best(p.id, 'infinity'),
          bestDaily: best(p.id, 'daily'),
        };
      }),
      reports: reports.map((r) => ({...r.value, id: r.key.slice(7)})),
      pictures: await this.pendingPictures(new Map(profiles.map((p) => [p.id, p.username]))),
      // Counts for every Loop sharing this project (supabase/admin_loop_stats.sql); null until installed.
      loops: await Promise.resolve()
        .then(() => this.repo.request('/rest/v1/rpc/aniloop_admin_loop_stats', {}))
        .catch(() => null),
    };
  }
  async pendingPictures(names) {
    const [rows, reviews] = await Promise.all([
      typeof this.repo.pendingPictures === 'function' ? this.repo.pendingPictures(50).catch(() => []) : [],
      typeof this.repo.list === 'function' ? this.repo.list('picture-review:', 50).catch(() => []) : [],
    ]);
    const ids = [...new Set([...rows, ...reviews].map((r) => r.owner_id))];
    const briefs =
      typeof this.repo.accountBriefs === 'function' ? await this.repo.accountBriefs(ids).catch(() => []) : [];
    const looks = new Map(briefs.map((b) => [b.owner_id, lookOf(b)]));
    return [
      ...rows.map((r) => ({
        ...looks.get(r.owner_id),
        userId: r.owner_id,
        username: names.get(r.owner_id) || 'Player',
        pictureUrl: r.picture ? `data:image/${r.pictureType || 'png'};base64,${r.picture}` : null,
      })),
      ...reviews.map((r) => ({
        ...looks.get(r.owner_id),
        userId: r.owner_id,
        username: names.get(r.owner_id) || 'Player',
        reviewId: r.value?.id,
        pictureUrl: r.value?.picture ? `data:image/${r.value.pictureType || 'png'};base64,${r.value.picture}` : null,
      })),
    ].filter((r) => r.pictureUrl);
  }
  async adminAction(actor, payload) {
    check(await this.repo.isAdmin(actor), 'Administrator access required.', 403);
    if (['read-streaks', 'set-streak'].includes(payload.action)) {
      const {userId, mode, current, best} = payload;
      check(validId(userId), 'Choose a player.');
      check(await this.repo.profile(userId), 'Player not found.', 404);
      if (payload.action === 'read-streaks') return this.accountStreaks(userId);
      check(['daily', 'infinity'].includes(mode), 'Choose a streak.');
      check(
        Number.isSafeInteger(current) &&
          Number.isSafeInteger(best) &&
          0 <= current &&
          current <= best &&
          best <= MAX_STREAK,
        'Enter whole numbers with the best streak at least as high as the current streak.',
      );
      return transaction(this.repo, actor, async (tx) => {
        tx.admin = true;
        const adjustment = {current, best, updatedBy: actor, updatedAt: timestamp()};
        if (mode === 'daily') {
          const day = today();
          // Check the Daily attempt revision so a concurrent completion counts exactly once.
          await tx.get('daily:' + userId);
          const {completedToday} = await this.repo.dailyStreak(userId, day);
          adjustment.anchor = completedToday ? day : previousDay(day);
          await tx.put(dailyAdjustmentKey(userId), adjustment, userId);
        } else {
          const key = 'infinity:' + userId;
          const record = (await tx.get(key)) || {current: 0, best: 0, revision: 0};
          record.streakAdjustment = adjustment;
          record.revision++;
          await tx.put(key, record, userId);
        }
        return {ok: true};
      });
    }
    if (payload.action === 'set-shards') {
      check(
        validId(payload.userId) &&
          Number.isSafeInteger(payload.shards) &&
          payload.shards >= 0 &&
          payload.shards <= 1_000_000_000,
        'Invalid shard balance.',
      );
      return transaction(this.repo, actor, async (tx) => {
        const a = (await tx.get('account:' + payload.userId)) || {
          shards: 0,
          equipped: 'classic',
          owned: [],
          claims: [],
          scores: [],
          picture: null,
        };
        a.shards = payload.shards;
        tx.admin = true;
        await tx.put('account:' + payload.userId, a, payload.userId);
        return {ok: true};
      });
    }
    if (payload.action === 'delete-report') {
      const key = 'report:' + cleanText(payload.reportId, 80);
      return transaction(this.repo, actor, async (tx) => {
        check(await tx.get(key), 'Report not found.', 404);
        tx.admin = true;
        await tx.remove(key);
        return {ok: true};
      });
    }
    if (payload.action === 'picture-review-approve' || payload.action === 'picture-review-reject') {
      check(validId(payload.userId) && validId(payload.reviewId), 'Choose a picture review.');
      return transaction(this.repo, actor, async (tx) => {
        const key = 'picture-review:' + payload.userId,
          review = await tx.get(key);
        check(review?.id === payload.reviewId, 'This review was replaced or already handled.', 409);
        if (payload.action === 'picture-review-approve') {
          const account = (await tx.get('account:' + payload.userId)) || newAccount();
          Object.assign(account, {
            picture: review.picture,
            pictureType: review.pictureType,
            pictureStatus: 'approved',
            pictureCheck: null,
            pictureChecked: timestamp(),
          });
          await tx.put('account:' + payload.userId, account, payload.userId);
        }
        await tx.remove(key);
        tx.admin = true;
        return {ok: true};
      });
    }
    if (payload.action === 'picture-approve' || payload.action === 'picture-reject') {
      check(validId(payload.userId), 'Choose a player.');
      return transaction(this.repo, actor, async (tx) => {
        const a = await tx.get('account:' + payload.userId);
        check(a?.picture, 'This player has no profile picture.', 404);
        if (payload.action === 'picture-approve') a.pictureStatus = 'approved';
        else Object.assign(a, {picture: null, pictureType: null, pictureStatus: null});
        tx.admin = true;
        await tx.put('account:' + payload.userId, a, payload.userId);
        return {ok: true};
      });
    }
    const target = payload.userId;
    const account = (fn) => {
      check(validId(target), 'Choose a player.');
      return transaction(this.repo, actor, async (tx) => {
        const a = (await tx.get('account:' + target)) || newAccount();
        const result = (await fn(a)) || {ok: true};
        tx.admin = true;
        await tx.put('account:' + target, a, target);
        return result;
      });
    };
    // Give every cosmetic of one type (frames, titles, …) or of all types at once.
    if (payload.action === 'grant-all') {
      const items = COSMETICS.filter((c) => payload.type === 'all' || c.type === payload.type).map((c) => c.id);
      check(items.length, 'Unknown cosmetic type.');
      return account((a) => {
        a.owned = Array.isArray(a.owned) ? a.owned : [];
        const added = items.filter((id) => !a.owned.includes(id));
        a.owned.push(...added);
        a.slots = normalizeSlots(a.slots);
        return {ok: true, added: added.length};
      });
    }
    if (payload.action === 'grant-item' || payload.action === 'revoke-item') {
      const def = COSMETICS.find((c) => c.id === payload.item);
      check(def, 'Unknown cosmetic.');
      return account((a) => {
        a.owned = Array.isArray(a.owned) ? a.owned : [];
        a.slots = normalizeSlots(a.slots);
        if (payload.action === 'grant-item') {
          if (!a.owned.includes(payload.item)) a.owned.push(payload.item);
        } else {
          a.owned = a.owned.filter((x) => x !== payload.item);
          if (a.equipped === payload.item) a.equipped = 'classic';
          for (const k of Object.keys(a.slots)) if (a.slots[k] === payload.item) a.slots[k] = null;
        }
      });
    }
    if (payload.action === 'add-shards') {
      check(Number.isSafeInteger(payload.amount) && Math.abs(payload.amount) <= 1_000_000, 'Invalid amount.');
      return account((a) => {
        a.shards = Math.max(0, Math.min(1_000_000_000, (a.shards || 0) + payload.amount));
        return {ok: true, shards: a.shards};
      });
    }
    if (payload.action === 'remove-picture')
      return account((a) => {
        check(a.picture, 'This player has no profile picture.', 404);
        Object.assign(a, {picture: null, pictureType: null, pictureStatus: null, pictureCheck: null});
      });
    if (payload.action === 'picture-approve-all' || payload.action === 'picture-recheck') {
      const rows = typeof this.repo.pendingPictures === 'function' ? await this.repo.pendingPictures(50) : [];
      let approved = 0,
        rejected = 0,
        waiting = 0;
      for (const row of rows) {
        const verdict =
          payload.action === 'picture-approve-all'
            ? {status: 'approved'}
            : await this.checkPicture(`data:image/${row.pictureType || 'png'};base64,${row.picture}`);
        if (verdict.status === 'pending') {
          waiting++;
          continue;
        }
        await transaction(this.repo, actor, async (tx) => {
          const a = await tx.get('account:' + row.owner_id);
          if (!a?.picture || a.picture !== row.picture) return;
          if (verdict.status === 'approved') {
            a.pictureStatus = 'approved';
            a.pictureCheck = null;
            approved++;
          } else {
            Object.assign(a, {picture: null, pictureType: null, pictureStatus: null, pictureCheck: null});
            rejected++;
          }
          tx.admin = true;
          await tx.put('account:' + row.owner_id, a, row.owner_id);
        });
      }
      return {
        ok: true,
        approved,
        rejected,
        waiting,
        reason: waiting && !this.moderationConfigured ? 'not-configured' : null,
      };
    }
    if (payload.action === 'reset-daily') {
      check(validId(target), 'Choose a player.');
      const day = today();
      await transaction(this.repo, actor, async (tx) => {
        tx.admin = true;
        await tx.remove('daily:' + target);
        await tx.remove(dailyResultPrefix(day) + target);
      });
      if (typeof this.repo.mutate === 'function')
        await this.repo.mutate(
          'DELETE',
          '/rest/v1/aniloop_scores?' +
            new URLSearchParams({user_id: 'eq.' + target, mode: 'eq.daily', seed: 'eq.' + day}),
        );
      return {ok: true};
    }
    if (payload.action === 'clear-scores') {
      check(validId(target) && ['infinity', 'daily', 'all'].includes(payload.mode), 'Choose a player and a mode.');
      check(typeof this.repo.mutate === 'function', 'Not available here.');
      const params = new URLSearchParams({user_id: 'eq.' + target});
      if (payload.mode !== 'all') params.set('mode', 'eq.' + payload.mode);
      await this.repo.mutate('DELETE', '/rest/v1/aniloop_scores?' + params);
      if (payload.mode !== 'infinity')
        await this.repo.mutate(
          'DELETE',
          '/rest/v1/aniloop_runtime?' + new URLSearchParams({owner_id: 'eq.' + target, key: 'like.daily-result:*'}),
        );
      return {ok: true};
    }
    if (payload.action === 'set-admin') {
      check(validId(target) && typeof payload.admin === 'boolean', 'Choose a player.');
      check(this.owners.has(actor), 'Only the owner can give or remove administrator access.', 403);
      check(!this.owners.has(target), 'The owner always keeps administrator access.');
      check(typeof this.repo.mutate === 'function', 'Not available here.');
      if (payload.admin)
        await this.repo.mutate('POST', '/rest/v1/aniloop_admins?on_conflict=user_id', {user_id: target}).catch((e) => {
          if (e.status !== 409) throw e;
        });
      else
        await this.repo.mutate('DELETE', '/rest/v1/aniloop_admins?' + new URLSearchParams({user_id: 'eq.' + target}));
      return {ok: true};
    }
    if (payload.action === 'rename') {
      const name = String(payload.username || '');
      check(validId(target) && /^[A-Za-z0-9_-]{3,24}$/.test(name), 'Usernames use 3 to 24 letters, numbers, _ or -.');
      check(typeof this.repo.mutate === 'function', 'Not available here.');
      await this.repo.mutate('PATCH', '/rest/v1/aniloop_profiles?' + new URLSearchParams({id: 'eq.' + target}), {
        username: name,
      });
      return {ok: true};
    }
    throw new GameError('Unknown administrator action.');
  }
}
