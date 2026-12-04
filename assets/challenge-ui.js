import {t, localize} from './i18n.js';
import {challengeMode, HARDCORE, packs} from './themed-packs.js';

export function createChallengeUI(ctx) {
  const {esc, button, fmt} = ctx;
  let run = null;
  let receivedAt = 0;
  let serverNow = 0;
  let busy = false;
  let error = '';
  const shown = () => ctx.view() === 'challenge';
  const active = () => shown() && !!run && !run.finished;
  const hardcore = () => active() && run.mode === 'hardcore';
  const ticking = () => hardcore() && !run.review && !!run.deadline;
  const clock = () => Math.max(0, Math.ceil((run.deadline - serverNow - performance.now() + receivedAt) / 1000));

  async function send(data) {
    if (!ctx.user() || busy) return;
    const owner = ctx.user().id;
    const previous = run;
    busy = true;
    try {
      const result = await ctx.api(
        data ? '/api/challenge/action' : '/api/challenge',
        data && {
          seed: run?.seed,
          step: run?.step,
          attempt: run?.game?.attempt,
          ...data,
        },
      );
      if (ctx.user()?.id !== owner) return;
      run = result.run;
      if (run?.review && previous?.seed === run.seed && (!previous.review || previous.step !== run.step))
        ctx.rememberMisses?.(run.game, run.category);
      serverNow = result.now;
      receivedAt = performance.now();
      if (run?.game && previous?.seed === run.seed && previous.step === run.step) {
        run.game.activeFrame = previous.game?.activeFrame;
        run.game.musicMode = previous.game?.musicMode;
      }
      if (shown() && run?.category) ctx.select(run.category);
      const changed = error || JSON.stringify(previous) !== JSON.stringify(run);
      error = '';
      if (shown() && changed) ctx.render();
    } catch (issue) {
      if (ctx.user()?.id === owner && shown()) {
        error = issue.message;
        ctx.render();
      }
    } finally {
      busy = false;
    }
  }

  function tick() {
    if (!ticking()) return;
    const timer = document.getElementById('challenge-timer');
    if (timer) timer.textContent = clock() + ' s';
    if (!clock()) send();
  }

  function overview() {
    if (!run?.overview) return '';
    return `<section class="run-overview" aria-label="Overview"><h2>Overview</h2><div class="run-overview-scroll"><table class="run-overview-table"><thead><tr><th scope="col">Question</th><th scope="col">Answer</th><th scope="col">You</th></tr></thead><tbody>${run.overview
      .map((row, i) => {
        const cell = ctx.answerCell(row.game, row.category);
        return `<tr><th scope="row">${i + 1}. ${esc(localize(ctx.category(row.category).name))}</th><td>${cell.correct}</td><td><strong>${fmt(cell.score)}</strong><div class="ov-given">${cell.given}</div></td></tr>`;
      })
      .join(
        '',
      )}</tbody><tfoot><tr><th scope="row" colspan="2">Total</th><td><strong>${fmt(run.score)}</strong></td></tr></tfoot></table></div></section>`;
  }

  function view() {
    const status = error ? `<p class="media-error" role="alert">${esc(error)}</p>` : '';
    if (!ctx.user())
      return `<section class="community-intro"><h1>${esc(t('pack.title'))}</h1><p>${t('challenge.signin')}</p>${button('login', 'Sign in')}</section>`;
    if (!run) {
      const card = (mode) => {
        const isHardcore = mode.id === HARDCORE.id;
        const meta = isHardcore
          ? t('pack.hardcore.meta')
          : [t('pack.meta.clues'), mode.ranked ? t('pack.meta.ranked') : t('challenge.practice')].join(' · ');
        return `<article class="challenge-card${isHardcore ? ' challenge-card-hardcore' : ''}"><div><h2>${esc(localize(mode.name))}</h2>${mode.description ? `<p>${esc(localize(mode.description))}</p>` : ''}<p class="challenge-meta">${esc(meta)}</p></div><div class="challenge-card-actions">${button('challenge:start:' + mode.id, 'Play', 'btn small')}${mode.ranked ? button('challenge:board:' + mode.id, 'Leaderboard', 'btn ghost small') : ''}</div></article>`;
      };
      return `<section class="community-intro"><h1>${esc(t('pack.title'))}</h1><p class="subtle">${t('pack.page.note')}</p></section>${status}<div class="challenge-grid">${[HARDCORE, ...packs].map(card).join('')}</div>`;
    }
    const mode = challengeMode(run.mode);
    if (run.finished)
      return `<section class="community-intro"><span class="mode-label">${esc(localize(mode.name))}</span><h1>${t('challenge.done')}</h1><p>${fmt(run.score)} / 40,000 points</p>${run.badge ? `<span class="reward-claimed">✦ ${t('challenge.finisher')}</span>` : ''}<div class="hero-actions">${button('challenge:close', 'Back to challenges')}${button('challenge:board:' + run.mode, 'Leaderboard', 'btn ghost')}</div></section>${status}${overview()}`;
    const result = run.review
      ? ctx.result(run.game, run.category, button('challenge:next', run.last ? 'See results' : 'Next question'))
      : '';
    return `<div class="game-heading"><div><span class="mode-label">${esc(localize(mode.name))} · ${t('game.question', {current: run.step + 1, total: 5})}</span><h1>${localize(ctx.category(run.category).name)}</h1><p class="subtle">${fmt(run.score)} points</p></div>${ticking() ? `<span id="challenge-timer" role="timer" class="duel-timer" aria-label="${t('game.time.left')}">${clock()} s</span>` : ''}</div>${status}<div class="game-layout"><section class="game-panel${hardcore() ? ' hardcore-round' : ''}" data-category="${run.category}" aria-label="Challenge question">${ctx.playable(run.game, run.category) ? ctx.question(run.game, run.category) : `<p class="media-error">${t('game.needs.library')}</p>`}${result}</section></div><div class="hero-actions">${button('challenge:close', 'End challenge', 'btn ghost small')}</div>`;
  }

  async function action(name) {
    const [prefix, operation, value] = name.split(':');
    if (prefix === 'challenge') {
      if (operation === 'board') await ctx.leaderboard(value);
      else if (operation === 'start') await send({action: 'start', mode: value});
      else if (operation !== 'close' || !active() || confirm(t('challenge.end.prompt')))
        await send({action: operation});
      return true;
    }
    if (!active()) return false;
    // While the answer is shown, only looking around is allowed (frames, audio/video); no more answers or clues.
    if (run.review && ['hint', 'skip-anidle', 'giveup', 'continue'].includes(prefix)) return true;
    if (hardcore() && ['hint', 'view-frame', 'music-mode', 'skip-anidle'].includes(prefix)) return true;
    if (prefix === 'hint' && !hardcore()) {
      if (run.category === 'screenshot' && Number(operation) < 3) run.game.activeFrame = Number(operation);
      if (['opening', 'ending'].includes(run.category)) run.game.musicMode = 'video';
      await send({action: 'hint', number: Number(operation)});
    } else if (prefix === 'view-frame' && !hardcore()) {
      const frame = Number(operation);
      if (frame === 0 || run.game.hints.includes(frame)) {
        run.game.activeFrame = frame;
        ctx.render();
      }
    } else if (prefix === 'music-mode' && !hardcore()) {
      run.game.musicMode = operation === 'video' && run.game.hints.length ? 'video' : 'audio';
      ctx.render();
    } else if (name === 'giveup' || (name === 'skip-anidle' && !hardcore())) {
      await send({action: name === 'skip-anidle' ? 'skip' : name});
    } else return false;
    return true;
  }
  async function submit(form) {
    if (run?.review) return;
    const data = new FormData(form);
    const entries =
      form.dataset.form === 'characters'
        ? Array.from({length: 4}, (_, i) => ({
            characterValue: data.get('character-' + i),
            animeValue: data.get('anime-' + i),
          }))
        : undefined;
    await send({action: 'answer', entries, value: data.get('answer')});
  }
  return {
    active,
    hardcore,
    action,
    submit,
    view,
    tick,
    themedPack: () => (active() && !run.review && challengeMode(run.mode)?.filters ? challengeMode(run.mode) : null),
    clear() {
      run = null;
      error = '';
    },
    load: () => send(),
  };
}
