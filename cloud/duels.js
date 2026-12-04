import {CATEGORIES, animeIndex, createSession} from '../core.js';
import {maskGame} from './mask.js';
import {answerRoom, check, dailyAction} from './engine.js';
import {transaction} from './store.js';

export const QUESTION_TIME = 30_000;
// Time per question. Quick match only pairs players who picked the same setting.
export const DUEL_TIMES = {quick: 30_000, bullet: 60_000, long: 180_000};
const timeOf = (match) => DUEL_TIMES[match?.time] || QUESTION_TIME;
const pickTime = (value) => (Object.hasOwn(DUEL_TIMES, value) ? value : 'quick');
const queueKeyOf = (time) => (time === 'quick' ? 'duel-queue' : 'duel-queue:' + time);
const WAIT_TIME = 120_000;
const pointer = (id) => 'duel-player:' + id;
// Separate Elo per time setting. Quick keeps the original key so existing ratings stay.
export const ratingPrefix = (time) =>
  time === 'bullet' || time === 'long' ? 'duel-' + time + '-rating:' : 'duel-rating:';
const ratingKey = (id, time) => ratingPrefix(time) + id;
const matchKey = (id) => 'duel:' + id;
const emptyRating = () => ({rating: 1000, played: 0, wins: 0, draws: 0});
const blocking = (match) => ['invite', 'playing'].includes(match?.phase);
const score = (games) => games.reduce((sum, game) => sum + (game.scores[0] || 0), 0);

export function changeRating(a, b, result) {
  const expected = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
  const delta = Math.round(32 * (result - expected));
  return [a, b].map((r, i) => ({
    rating: r.rating + (i ? -delta : delta),
    played: r.played + 1,
    wins: r.wins + Number(result === (i ? 0 : 1)),
    draws: r.draws + Number(result === 0.5),
  }));
}

export class Duels {
  constructor(repo, pack, now = Date.now) {
    this.repo = repo;
    this.pack = pack;
    this.now = now;
  }
  async match(tx, actor) {
    const link = await tx.get(pointer(actor));
    return link ? tx.get(matchKey(link.id)) : null;
  }
  start(match, now) {
    // match.id is public; the questions come from a seed that never leaves the server.
    const session = createSession('infinity', 1, crypto.randomUUID(), this.pack.anime, this.pack.key);
    const questions = CATEGORIES.map(({id}) => {
      const game = session.games[id];
      const index = id === 'anidle' ? 0 : 1;
      return {
        ...game,
        questions: [game.questions[index]],
        levels: [game.levels[index]],
        frames: game.frames.length ? [game.frames[index]] : [],
        characterRefs: game.characterRefs.length ? [game.characterRefs[index]] : [],
      };
    });
    Object.assign(match, {
      phase: 'playing',
      step: 0,
      deadline: now + timeOf(match),
      answers: Object.fromEntries(match.players.map(({id}) => [id, structuredClone(questions)])),
    });
  }
  async advance(tx, match, now) {
    if (!match) return false;
    if (match.phase === 'invite' && match.deadline <= now) {
      match.phase = 'cancelled';
      return true;
    }
    let changed = false;
    while (match.phase === 'playing') {
      const games = match.players.map(({id}) => match.answers[id][match.step]);
      if (now < match.deadline && !games.every((game) => game.done)) break;
      const category = CATEGORIES[match.step].id;
      for (const game of games) if (!game.done) answerRoom(game, category, 0, {}, this.pack, true);
      changed = true;
      if (match.step === CATEGORIES.length - 1) {
        const ids = match.players.map(({id}) => id);
        const scores = ids.map((id) => score(match.answers[id]));
        const result = scores[0] === scores[1] ? 0.5 : Number(scores[0] > scores[1]);
        const before = await Promise.all(
          ids.map(async (id) => (await tx.get(ratingKey(id, match.time))) || emptyRating()),
        );
        const ratings = changeRating(before[0], before[1], result);
        for (const [i, id] of ids.entries()) await tx.put(ratingKey(id, match.time), ratings[i], id);
        Object.assign(match, {
          phase: 'complete',
          winner: result === 0.5 ? null : ids[result === 1 ? 0 : 1],
          ratings: Object.fromEntries(
            ids.map((id, i) => [id, {rating: ratings[i].rating, delta: ratings[i].rating - before[i].rating}]),
          ),
        });
      } else {
        match.step++;
        match.deadline = Math.min(now, match.deadline) + timeOf(match);
      }
    }
    return changed;
  }
  async make(tx, first, second, quick, now, time = 'quick') {
    const match = {
      id: crypto.randomUUID(),
      players: [first, second],
      phase: 'invite',
      deadline: now + WAIT_TIME,
      time: pickTime(time),
    };
    if (quick) this.start(match, now);
    for (const {id} of match.players) await tx.put(pointer(id), {id: match.id}, id);
    await tx.put(matchKey(match.id), match, first.id);
    return match;
  }
  // The player's current question, masked until answered (see mask.js).
  maskedGame(match, actor) {
    if (match.phase !== 'playing' || !match.answers?.[actor]) return {game: null, maskedMedia: {}};
    this.byId ??= animeIndex(this.pack);
    const {game, media} = maskGame(match.answers[actor][match.step], CATEGORIES[match.step].id, {
      byId: this.byId,
      prefix: 'duel',
      salt: match.id,
    });
    return {game, maskedMedia: media};
  }
  view(match, actor) {
    if (!match || match.phase === 'cancelled') return null;
    return {
      id: match.id,
      phase: match.phase,
      invited: match.phase === 'invite' && match.players[1].id === actor,
      step: match.step,
      deadline: match.deadline,
      winner: match.winner,
      ratings: match.ratings,
      time: pickTime(match.time),
      seconds: timeOf(match) / 1000,
      // After the last question both players see every answer side by side.
      review:
        match.phase === 'complete'
          ? CATEGORIES.map(({id}, i) => ({
              category: id,
              games: Object.fromEntries(match.players.map((p) => [p.id, match.answers[p.id][i]])),
            }))
          : null,
      category: match.phase === 'playing' ? CATEGORIES[match.step].id : null,
      ...this.maskedGame(match, actor),
      players: match.players.map((p) => ({...p, score: score(match.answers?.[p.id] || [])})),
    };
  }
  async play(actor, data = {}, invitedUser = null) {
    return transaction(this.repo, actor, async (tx) => {
      const now = this.now();
      let match = await this.match(tx, actor);
      let changed = await this.advance(tx, match, now);
      if (changed) await tx.put(matchKey(match.id), match, match.players[0].id);
      const action = data.action;
      const time = pickTime(data.time);
      const queueKey = queueKeyOf(time);
      const storedQueue = (await tx.get(queueKey))?.waiting;
      let waiting = storedQueue?.until > now ? storedQueue : null;
      // Leave any other time queue so a player waits in one queue at most.
      const otherQueues = async () => {
        let queuedTime = waiting?.id === actor ? time : null;
        for (const other of Object.keys(DUEL_TIMES)) {
          if (other === time) continue;
          const entry = (await tx.get(queueKeyOf(other)))?.waiting;
          if (entry?.id !== actor || !(entry.until > now)) continue;
          if (['invite', 'quick', 'leave-queue'].includes(action))
            await tx.put(queueKeyOf(other), {waiting: null}, null);
          else queuedTime = other;
        }
        return queuedTime;
      };
      if (action === 'invite' || action === 'quick') {
        check(!blocking(match), 'Finish or cancel your existing Duel first.', 409);
        const target = invitedUser || (action === 'quick' && waiting?.id !== actor ? waiting : null);
        const player = await this.repo.profile(actor);
        check(player, 'Finish setting up your account first.');
        check(!target || target.id !== actor, 'Choose another player.');
        const opponent = target ? await this.match(tx, target.id) : null;
        if (await this.advance(tx, opponent, now))
          await tx.put(matchKey(opponent.id), opponent, opponent.players[0].id);
        if (action === 'invite')
          check(target && !blocking(opponent), 'That friend already has a pending or active Duel.', 409);
        if (target && !blocking(opponent)) {
          match = await this.make(
            tx,
            {id: actor, username: player.username},
            {id: target.id, username: target.username},
            action === 'quick',
            now,
            time,
          );
          if ([actor, target.id].includes(waiting?.id)) waiting = null;
        } else {
          waiting = {id: actor, username: player.username, until: now + WAIT_TIME, time};
          await tx.remove(pointer(actor));
          match = null;
        }
        changed = false;
        await tx.put(queueKey, {waiting}, null);
      } else if (action === 'leave-queue') {
        if (waiting?.id === actor) {
          waiting = null;
          await tx.put(queueKey, {waiting}, null);
        }
      } else if (action) {
        check(match && data.id === match.id, 'This Duel has changed. Open the latest match.', 409);
        if (action === 'accept' || action === 'cancel') {
          check(match.phase === 'invite', 'This invitation has expired.', 409);
          if (action === 'accept') {
            check(match.players[1].id === actor, 'Only your invited friend can accept.', 403);
            this.start(match, now);
          } else match.phase = 'cancelled';
          changed = true;
        } else if (action === 'close') {
          check(match.phase === 'complete', 'Finish your Duel first.', 409);
          await tx.remove(pointer(actor));
          match = null;
          changed = false;
        } else if (match.phase === 'playing' && match.step === data.step) {
          const category = CATEGORIES[match.step].id;
          const game = match.answers[actor][match.step];
          check(data.attempt === game.attempt, 'The question changed. Try again.', 409);
          dailyAction({games: {[category]: game}}, category, {...data, index: 0}, this.pack);
          changed = true;
          await this.advance(tx, match, now);
        } else if (!changed) check(false, 'The question timer has ended.', 409);
      }
      if (changed) await tx.put(matchKey(match.id), match, match.players[0].id);
      const queuedTime = await otherQueues();
      return {match: this.view(match, actor), queued: !!queuedTime, queuedTime, now};
    });
  }
}
