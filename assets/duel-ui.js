import {t, localize} from './i18n.js';
import {avatarMarkup} from './avatar.js';
import {bannerClass, nameMarkup} from './cosmetics.js';

const TIMES = [
  ['quick', 'Quick', '30 s'],
  ['bullet', 'Bullet', '1 min'],
  ['long', 'Long', '3 min'],
];
const timeLabel = (id) => {
  const [, name, length] = TIMES.find(([key]) => key === id) || TIMES[0];
  return `${name} · ${length} per question`;
};
const clockText = (seconds) =>
  seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : seconds + ' s';

export function createDuelUI(ctx) {
  const {esc, button, fmt} = ctx;
  let match = null;
  let queued = false;
  let queuedTime = null;
  let time = (() => {
    try {
      return TIMES.some(([id]) => id === localStorage.getItem('aniloop-duel-time'))
        ? localStorage.getItem('aniloop-duel-time')
        : 'quick';
    } catch {
      return 'quick';
    }
  })();
  let busy = false;
  let polling = false;
  let lastPoll = 0;
  let generation = 0;
  let serverNow = 0;
  let receivedAt = 0;
  let error = '';
  const active = () => ctx.view() === 'duel' && match?.phase === 'playing';
  const displayClock = () =>
    Math.max(0, Math.ceil((match.deadline - serverNow - performance.now() + receivedAt) / 1000));
  const signature = (m) => JSON.stringify(m && [m.id, m.phase, m.step, m.game, m.players, m.ratings]);

  function accept(result, force) {
    const previous = match;
    const wasQueued = queued;
    match = result.match;
    if (match?.phase === 'complete' && previous?.id === match.id && previous.phase !== 'complete') {
      for (const {category, games} of match.review || []) ctx.rememberMisses?.(games[ctx.user()?.id], category);
    }
    queued = result.queued;
    queuedTime = result.queuedTime || null;
    if (queuedTime) time = queuedTime;
    serverNow = result.now;
    receivedAt = performance.now();
    error = '';
    if (match?.game && previous?.id === match.id && previous.step === match.step) {
      match.game.activeFrame = previous.game?.activeFrame;
      match.game.musicMode = previous.game?.musicMode;
    }
    const changed = signature(previous) !== signature(match) || wasQueued !== queued;
    if (match?.category && ctx.view() === 'duel') ctx.select(match.category);
    if ((changed || force) && ctx.view() === 'duel') ctx.render();
  }

  async function poll(force = false) {
    if (!ctx.user() || busy || polling || ctx.view() !== 'duel') return;
    if (!force && performance.now() - lastPoll < 900) return;
    const owner = ctx.user().id;
    const request = generation;
    polling = true;
    lastPoll = performance.now();
    try {
      const result = await ctx.api('/api/duel');
      if (ctx.user()?.id === owner && generation === request) accept(result, force || !!error);
    } catch (cause) {
      if (ctx.user()?.id === owner && generation === request && ctx.view() === 'duel' && !error) {
        error = cause.message;
        ctx.render();
      }
    } finally {
      polling = false;
    }
  }

  async function mutate(action, extra = {}) {
    if (!ctx.user() || busy) return;
    const owner = ctx.user().id;
    busy = true;
    generation++;
    const draft = action === 'hint' ? document.querySelector('#answer')?.value : undefined;
    const question = match?.step;
    try {
      const result = await ctx.api('/api/duel/action', {
        action,
        id: match?.id,
        step: match?.step,
        attempt: match?.game?.attempt,
        time,
        ...extra,
      });
      if (ctx.user()?.id === owner) {
        accept(result, true);
        const field = document.querySelector('#answer');
        if (draft && field && question === match?.step) {
          field.value = draft;
          field.focus();
        }
      }
    } catch (cause) {
      if (ctx.user()?.id === owner && ctx.view() === 'duel') {
        error = cause.message;
        ctx.render();
      }
    } finally {
      busy = false;
    }
  }

  function tick() {
    if (ctx.view() !== 'duel') return;
    if (active()) {
      const timer = document.getElementById('duel-timer');
      if (timer) timer.textContent = clockText(displayClock());
    }
    poll();
  }

  function roster() {
    return `<ul class="duel-players">${match.players
      .map((player) => {
        const self = player.id === ctx.user()?.id;
        const rating = match.ratings?.[player.id];
        return `<li class="duel-player${bannerClass(player)}">${avatarMarkup(player.username, player.pictureUrl, esc, player.frame)}<strong>${nameMarkup(player.username, player, esc)}${self ? '<small class="subtle">You</small>' : ''}</strong><span>${fmt(player.score)} pts${rating ? `<small>Rating ${fmt(rating.rating)} (${rating.delta > 0 ? '+' : ''}${rating.delta})</small>` : ''}</span></li>`;
      })
      .join('')}</ul>`;
  }

  // Every question of a finished Duel: the correct answer and what each player answered.
  function overview() {
    if (!match.review) return '';
    const players = match.players;
    return `<section class="run-overview" aria-label="Duel overview"><h2>Overview</h2><div class="run-overview-scroll"><table class="run-overview-table"><thead><tr><th scope="col">Question</th><th scope="col">Answer</th>${players.map((p) => `<th scope="col">${esc(p.username)}${p.id === ctx.user()?.id ? ' <small class="subtle">(you)</small>' : ''}</th>`).join('')}</tr></thead><tbody>${match.review
      .map((row, i) => {
        const cells = players.map((p) => ctx.answerCell(row.games[p.id], row.category));
        const best = Math.max(...cells.map((c) => c.score));
        return `<tr><th scope="row">${i + 1}. ${esc(localize(ctx.category(row.category).name))}</th><td>${cells[0].correct}</td>${cells.map((c) => `<td class="${c.score && c.score === best ? 'is-best' : ''}"><strong>${fmt(c.score)}</strong><div class="ov-given">${c.given}</div></td>`).join('')}</tr>`;
      })
      .join(
        '',
      )}</tbody><tfoot><tr><th scope="row" colspan="2">Total</th>${players.map((p) => `<td><strong>${fmt(p.score)}</strong></td>`).join('')}</tr></tfoot></table></div></section>`;
  }

  function view() {
    const status = error ? `<p class="media-error" role="alert">${esc(error)}</p>` : '';
    if (!ctx.user())
      return `<section class="community-intro"><h1>${t('duels.ranked')}</h1><p>${t('duels.signin')}</p>${button('login', 'Sign in')}</section>`;
    if (!match) {
      const picker = `<div class="duel-time-picker"><span class="subtle">Time per question</span><div class="segmented" role="group" aria-label="Time per question">${TIMES.map(([id, name, length]) => button('duel:time:' + id, `${name} <small>${length}</small>`, time === id ? 'selected' : '', 'aria-pressed="' + (time === id) + '"' + (queued ? ' disabled' : ''))).join('')}</div></div>`;
      return `<section class="community-intro"><h1>${t('duels.ranked')}</h1><p>${t('duels.intro')}</p>${button('duel:leaderboard', 'Duel leaderboard', 'btn ghost small')}</section>${status}${picker}<div class="room-create-grid"><article class="room-mode-card"><h2>${t('duels.invite')}</h2><form data-duel-form><div class="field"><label for="duel-friend">${t('duels.username')}</label><input id="duel-friend" name="username" required maxlength="24" autocomplete="off"></div><button class="btn" type="submit"${queued ? ' disabled' : ''}>${t('duels.send')}</button></form></article><article class="room-mode-card"><h2>${t('duels.quick')}</h2>${queued ? `<p role="status">${t('duels.wait')} <span class="subtle">(${esc(timeLabel(queuedTime || time))})</span></p>` + button('duel:leave-queue', 'Leave queue', 'btn secondary') : button('duel:quick', 'Find a match')}</article></div>`;
    }
    const opponent = match.players.find(({id}) => id !== ctx.user().id);
    if (match.phase === 'invite')
      return `<section class="community-intro"><h1>${match.invited ? t('duels.invitation') : t('duels.invite.sent')}</h1><p>${match.invited ? t('duels.invitee', {username: esc(opponent.username)}) : t('duels.inviter', {username: esc(opponent.username)})}</p><p class="subtle">${esc(timeLabel(match.time))}</p><div class="hero-actions">${match.invited ? button('duel:accept', 'Accept Duel') : ''}${button('duel:cancel', match.invited ? 'Decline' : 'Cancel invitation', 'btn secondary')}</div></section>${status}`;
    if (match.phase === 'complete')
      return `<section class="community-intro"><h1>${match.winner === null ? t('duels.draw') : match.winner === ctx.user().id ? t('duels.win') : t('duels.other.win', {username: esc(opponent.username)})}</h1><div class="hero-actions">${button('duel:close', 'Back to Duels')}${button('duel:leaderboard', 'Duel leaderboard', 'btn ghost')}</div></section>${status}${roster()}${overview()}`;
    const playable = ctx.playable(match.game, match.category);
    return `<div class="game-heading"><div><span class="mode-label">${t('game.question', {current: match.step + 1, total: 5})}</span><h1>${localize(ctx.category(match.category).name)}</h1></div><span id="duel-timer" role="timer" class="duel-timer" aria-label="${t('game.time.left')}">${clockText(displayClock())}</span></div>${status}${roster()}<div class="game-layout"><section class="game-panel" aria-label="Duel question">${playable ? ctx.question(match.game, match.category) : `<p class="media-error">${t('game.needs.library')}</p>`}${match.game.done ? `<p class="subtle" role="status">${t('stage.wait')}</p>` : ''}</section></div>`;
  }

  async function action(name) {
    if (name.startsWith('duel:')) {
      const [, operation, value] = name.split(':');
      if (operation === 'time') {
        if (!queued && TIMES.some(([id]) => id === value)) {
          time = value;
          try {
            localStorage.setItem('aniloop-duel-time', value);
          } catch {}
          ctx.render();
        }
      } else if (operation === 'leaderboard') await ctx.leaderboard('duel', match?.time || time);
      else await mutate(operation);
      return true;
    }
    if (!active()) return false;
    if (name.startsWith('hint:')) {
      const number = Number(name.split(':')[1]);
      if (match.category === 'screenshot' && number < 3) match.game.activeFrame = number;
      if (['opening', 'ending'].includes(match.category)) match.game.musicMode = 'video';
      await mutate('hint', {number});
    } else if (name.startsWith('view-frame:')) {
      const frame = Number(name.split(':')[1]);
      if (frame === 0 || match.game.hints.includes(frame)) {
        match.game.activeFrame = frame;
        ctx.render();
      }
    } else if (name.startsWith('music-mode:')) {
      match.game.musicMode = name.split(':')[1] === 'video' && match.game.hints.length ? 'video' : 'audio';
      ctx.render();
    } else if (name === 'skip-anidle' || name === 'giveup') await mutate(name === 'skip-anidle' ? 'skip' : name);
    else return false;
    return true;
  }

  async function submit(form) {
    const data = new FormData(form);
    if (form.matches('[data-duel-form]')) await mutate('invite', {username: data.get('username')});
    else if (form.dataset.form === 'characters') {
      const entries = Array.from({length: 4}, (_, i) => ({
        characterValue: data.get('character-' + i),
        animeValue: data.get('anime-' + i),
      }));
      await mutate('answer', {entries});
    } else await mutate('answer', {value: data.get('answer')});
  }

  return {
    active,
    action,
    poll,
    view,
    submit,
    tick,
    clear() {
      generation++;
      match = null;
      queued = false;
      error = '';
    },
  };
}
