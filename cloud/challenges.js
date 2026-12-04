import {CATEGORIES, animeIndex, createSession, practiceCategories} from '../core.js';
import {maskGame} from './mask.js';
import {challengeMode, themedEntries} from '../assets/themed-packs.js';
import {answerRoom, check, dailyAction} from './engine.js';
import {transaction} from './store.js';

export const HARDCORE_TIME = 15_000;
export const HARDCORE_BADGE_SCORE = 30000;
const scoreTotal = (questions) => questions.reduce((sum, game) => sum + (game.scores[0] || 0), 0);
const completed = (run) => run.step === CATEGORIES.length;
// Every question answered: either past the last step or reviewing the last answer.
const allAnswered = (run) => completed(run) || (run.review && run.step === CATEGORIES.length - 1);

export class Challenges {
  constructor(repo, pack, clock = Date.now) {
    this.repo = repo;
    this.pack = pack;
    this.now = clock;
  }
  start(id, now) {
    const mode = challengeMode(id);
    check(mode, 'Choose a challenge.');
    const entries = themedEntries(this.pack.anime, mode.filters);
    check(
      practiceCategories(entries).length === CATEGORIES.length,
      'This pack needs more questions in the media pool.',
    );
    // The run id is sent to the browser; the questions come from a separate seed that never leaves the server.
    const seed = crypto.randomUUID();
    const session = createSession('infinity', 1, crypto.randomUUID(), entries, this.pack.key, null, true);
    const hardcore = id === 'hardcore';
    const questions = CATEGORIES.map(({id: category}) => {
      const game = session.games[category];
      const index = category === 'anidle' ? 0 : hardcore ? 2 : 1;
      return {
        ...game,
        questions: [game.questions[index]],
        levels: [game.levels[index]],
        frames: game.frames.length ? [game.frames[index]] : [],
        characterRefs: game.characterRefs.length ? [game.characterRefs[index]] : [],
      };
    });
    return {seed, mode: id, questions, step: 0, deadline: hardcore ? now + HARDCORE_TIME : null};
  }
  advance(run, anchor) {
    run.step++;
    if (run.mode === 'hardcore') run.deadline = anchor + HARDCORE_TIME;
  }
  // Shows the finished question (score + answer) until the player continues; the Hardcore clock is paused.
  review(run) {
    run.review = true;
    run.deadline = null;
  }
  expire(run, now) {
    if (completed(run) || run.review || !run.deadline || now < run.deadline) return false;
    answerRoom(run.questions[run.step], CATEGORIES[run.step].id, 0, {}, this.pack, true);
    this.review(run);
    return true;
  }
  view(run, now) {
    if (!run) return {run: null, now};
    const finished = completed(run);
    const score = scoreTotal(run.questions);
    this.byId ??= animeIndex(this.pack);
    const masked = finished
      ? null
      : maskGame(run.questions[run.step], CATEGORIES[run.step].id, {
          byId: this.byId,
          prefix: 'challenge',
          salt: run.seed,
        });
    return {
      run: {
        seed: run.seed,
        mode: run.mode,
        step: run.step,
        deadline: finished ? null : run.deadline,
        finished,
        score,
        badge: allAnswered(run) && run.mode === 'hardcore' && score >= HARDCORE_BADGE_SCORE,
        review: !finished && !!run.review,
        last: !finished && run.step === CATEGORIES.length - 1,
        category: finished ? null : CATEGORIES[run.step].id,
        game: finished ? null : masked.game,
        maskedMedia: finished ? {} : masked.media,
        // End-of-run overview: every question with its answer, only once the run is over.
        overview: finished ? run.questions.map((game, i) => ({category: CATEGORIES[i].id, game})) : null,
      },
      now,
    };
  }
  async play(actor, data = {}) {
    return transaction(this.repo, actor, async (tx) => {
      const key = 'challenge:' + actor;
      const now = this.now();
      let run = await tx.get(key);
      let changed = false;
      if (data.action === 'start') {
        run = this.start(data.mode, now);
        changed = true;
      } else if (data.action === 'close') {
        await tx.remove(key);
        return this.view(null, now);
      } else if (run) {
        changed = this.expire(run, now);
        if (data.action === 'next' && run.seed === data.seed && run.step === data.step && run.review) {
          run.review = false;
          this.advance(run, now);
          changed = true;
        } else if (
          data.action &&
          data.action !== 'next' &&
          run.seed === data.seed &&
          run.step === data.step &&
          !completed(run) &&
          !run.review
        ) {
          check(run.mode !== 'hardcore' || !['hint', 'skip'].includes(data.action), 'Hardcore has no clues.');
          const category = CATEGORIES[run.step].id;
          const game = run.questions[run.step];
          check(data.attempt === game.attempt, 'The question changed. Try again.', 409);
          dailyAction({games: {[category]: game}}, category, {...data, index: 0}, this.pack);
          if (game.done) this.review(run);
          changed = true;
        }
      }
      if (changed) {
        if (allAnswered(run) && !run.published && challengeMode(run.mode).ranked) {
          const key = 'challenge-score:' + run.mode + ':' + actor;
          const prior = (await tx.get(key)) || {score: 0, rounds: 0};
          await tx.put(
            key,
            {mode: run.mode, score: Math.max(prior.score, scoreTotal(run.questions)), rounds: prior.rounds + 1},
            actor,
          );
          run.published = true;
        }
        await tx.put(key, run, actor);
      }
      return this.view(run, now);
    });
  }
}
