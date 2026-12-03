import {avatarMarkup} from './avatar.js';
import {bannerClass, nameMarkup} from './cosmetics.js';

export function createDuelUI(ctx) {
  const {esc, button, fmt} = ctx;
  let match = null;
  let queued = false;
  let busy = false;
  let polling = false;
  let lastPoll = 0;
  let generation = 0;
  let serverNow = 0;
  let receivedAt = 0;
  let error = '';
  const active = () => ctx.view() === 'duel' && match?.phase === 'playing';
  const displayClock = () => Math.max(0, Math.ceil((match.deadline - serverNow - performance.now() + receivedAt) / 1000));
  const signature = (m) => JSON.stringify(m && [m.id, m.phase, m.step, m.game, m.players, m.ratings]);

  function accept(result, force) {
    const previous = match;
    const wasQueued = queued;
    match = result.match;
    queued = result.queued;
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
        action, id: match?.id, step: match?.step, attempt: match?.game?.attempt, ...extra,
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
      if (timer) timer.textContent = displayClock() + ' s';
    }
    poll();
  }

  function roster() {
    return `<ul class="duel-players">${match.players.map((player) => {
      const self = player.id === ctx.user()?.id;
      const rating = match.ratings?.[player.id];
      return `<li class="duel-player${bannerClass(player)}">${avatarMarkup(player.username, player.pictureUrl, esc, player.frame)}<strong>${nameMarkup(player.username, player, esc)}${self ? '<small class="subtle">You</small>' : ''}</strong><span>${fmt(player.score)} pts${rating ? `<small>Rating ${fmt(rating.rating)} (${rating.delta > 0 ? '+' : ''}${rating.delta})</small>` : ''}</span></li>`;
    }).join('')}</ul>`;
  }

  function view() {
    const status = error ? `<p class="media-error" role="alert">${esc(error)}</p>` : '';
    if (!ctx.user())
      return `<section class="community-intro"><h1>Ranked Duels</h1><p>Sign in to challenge a friend or find a match.</p>${button('login', 'Sign in')}</section>`;
    if (!match) {
      return `<section class="community-intro"><h1>Ranked Duels</h1><p>Two players, five shared questions, 30 seconds per question. Highest score wins and both players’ ratings update.</p>${button('duel:leaderboard', 'Duel leaderboard', 'btn ghost small')}</section>${status}<div class="room-create-grid"><article class="room-mode-card"><h2>Challenge a friend</h2><form data-duel-form><div class="field"><label for="duel-friend">Friend’s AniLoop username</label><input id="duel-friend" name="username" required maxlength="24" autocomplete="off"></div><button class="btn" type="submit"${queued ? ' disabled' : ''}>Send invitation</button></form></article><article class="room-mode-card"><h2>Quick match</h2>${queued ? '<p role="status">Waiting for another player…</p>' + button('duel:leave-queue', 'Leave queue', 'btn secondary') : button('duel:quick', 'Find a match')}</article></div>`;
    }
    const opponent = match.players.find(({id}) => id !== ctx.user().id);
    if (match.phase === 'invite')
      return `<section class="community-intro"><h1>${match.invited ? 'Duel invitation' : 'Invitation sent'}</h1><p>${match.invited ? `${esc(opponent.username)} challenged you to a ranked Duel.` : `Waiting for ${esc(opponent.username)} to accept.`}</p><div class="hero-actions">${match.invited ? button('duel:accept', 'Accept Duel') : ''}${button('duel:cancel', match.invited ? 'Decline' : 'Cancel invitation', 'btn secondary')}</div></section>${status}`;
    if (match.phase === 'complete')
      return `<section class="community-intro"><h1>${match.winner === null ? 'Draw' : match.winner === ctx.user().id ? 'You won the Duel' : esc(opponent.username) + ' won the Duel'}</h1><div class="hero-actions">${button('duel:close', 'Back to Duels')}${button('duel:leaderboard', 'Duel leaderboard', 'btn ghost')}</div></section>${status}${roster()}`;
    const playable = ctx.playable(match.game, match.category);
    return `<div class="game-heading"><div><span class="mode-label">Question ${match.step + 1} / 5</span><h1>${ctx.category(match.category).name}</h1></div><span id="duel-timer" role="timer" class="duel-timer" aria-label="Time remaining">${displayClock()} s</span></div>${status}${roster()}<section class="game-panel" aria-label="Duel question">${playable ? ctx.question(match.game, match.category) : '<p class="media-error">This question needs the latest anime library.</p>'}${match.game.done ? '<p class="subtle" role="status">Answer recorded. Waiting for the next question.</p>' : ''}</section>`;
  }

  async function action(name) {
    if (name.startsWith('duel:')) {
      const operation = name.split(':')[1];
      if (operation === 'leaderboard') await ctx.leaderboard();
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
        characterValue: data.get('character-' + i), animeValue: data.get('anime-' + i),
      }));
      await mutate('answer', {entries});
    } else await mutate('answer', {value: data.get('answer')});
  }

  return {active, action, poll, view, submit, tick, clear() {
    generation++;
    match = null;
    queued = false;
    error = '';
  }};
}

