import {localize} from './i18n.js';
import {releasedWrappedYear, runningWrappedYear, summarizeWrapped} from './wrapped.js';

const TIME_NAMES = {quick: 'Quick', bullet: 'Bullet', long: 'Long'};
const pretty = (day) =>
  new Date(day + 'T12:00:00Z').toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'});

export function createWrappedUI(ctx) {
  const {esc, button, fmt} = ctx;
  let data = null;
  let error = '';
  let loading = false;

  const year = () => releasedWrappedYear() || (ctx.isAdmin() ? runningWrappedYear() : null);

  async function load() {
    if (!ctx.user() || loading) return;
    const owner = ctx.user().id;
    loading = true;
    error = '';
    try {
      const result = await ctx.api('/api/wrapped?year=' + year());
      if (ctx.user()?.id === owner) data = result;
    } catch (cause) {
      error = cause.message;
    } finally {
      loading = false;
      if (ctx.view() === 'wrapped') ctx.render();
    }
  }

  function shareText(w) {
    return [
      `My AniLoop Wrapped ${w.year}`,
      `${fmt(w.rounds)} rounds · ${fmt(w.points)} points · ${fmt(w.activeDays)} active days`,
      w.strongest ? `Strongest category: ${localize(w.strongest.name)}` : '',
      w.best ? `Best round: ${fmt(w.best.score)}` : '',
      location.origin + location.pathname,
    ]
      .filter(Boolean)
      .join('\n');
  }

  async function share() {
    if (!data) return;
    const text = shareText(summary());
    try {
      if (navigator.share) await navigator.share({text});
      else {
        await navigator.clipboard.writeText(text);
        ctx.toast('Copied your Wrapped.');
      }
    } catch {}
  }

  function summary() {
    return summarizeWrapped(data.year, data.rows, {
      duel: data.duel,
      dailyBest: ctx.dailyBest(),
      infinityBest: ctx.infinityBest(),
      achievements: ctx.achievements(),
    });
  }

  const card = (label, value, note = '', cls = '') =>
    `<article class="wrapped-card ${cls}"><span>${esc(label)}</span><strong>${value}</strong>${note ? `<small>${note}</small>` : ''}</article>`;

  function view() {
    if (!ctx.user())
      return `<section class="community-intro"><h1>AniLoop Wrapped</h1><p>Sign in to see your year on AniLoop.</p>${button('login', 'Sign in')}</section>`;
    if (!year())
      return `<section class="community-intro"><h1>AniLoop Wrapped</h1><p>The first AniLoop Wrapped arrives on 1 December 2027 and covers your whole AniLoop year.</p>${button('home', 'Back to overview', 'btn ghost')}</section>`;
    if (error)
      return `<section class="community-intro"><h1>AniLoop Wrapped</h1><p class="media-error" role="alert">${esc(error)}</p>${button('wrapped-retry', 'Try again')}</section>`;
    if (!data || loading)
      return `<section class="community-intro"><h1>AniLoop Wrapped</h1><p role="status">Putting your year together…</p></section>`;
    const w = summary();
    const intro = `<section class="wrapped-hero"><span class="mode-label">${data.preview ? 'Admin preview · year still running' : 'Your AniLoop year'}</span><h1>Wrapped ${w.year}</h1><p>${esc(pretty(w.from))} – ${esc(pretty(w.to))}</p></section>`;
    if (!w.rounds)
      return `${intro}<section class="community-intro"><p>No finished rounds on your account in this AniLoop year. Play this year and come back next December.</p>${button('home', 'Play now')}</section>`;
    const bars = w.categories
      .filter((c) => c.rate !== null)
      .map(
        (c) =>
          `<div class="wrapped-bar"><span>${esc(localize(c.name))}</span><i style="--rate:${Math.round(c.rate * 100)}%"></i><strong>${Math.round(c.rate * 100)}%</strong></div>`,
      )
      .join('');
    return `${intro}<div class="wrapped-grid">${[
      card('Rounds played', fmt(w.rounds), `${fmt(w.dailies)} Dailies · ${fmt(w.infinity)} Infinity`, 'wrapped-big'),
      card('Points collected', fmt(w.points), '', 'wrapped-big'),
      card('Active days', fmt(w.activeDays), w.longestRun > 1 ? `Longest run: ${fmt(w.longestRun)} days in a row` : ''),
      w.best
        ? card(
            'Best round',
            fmt(w.best.score),
            `${w.best.mode === 'daily' ? 'Daily' : 'Infinity'} · ${esc(pretty(w.best.day))}`,
          )
        : '',
      w.perfect ? card('Perfect rounds', fmt(w.perfect), 'Every point in the round') : '',
      w.busiestMonth ? card('Busiest month', esc(w.busiestMonth.name), `${fmt(w.busiestMonth.rounds)} rounds`) : '',
      w.strongest
        ? card(
            'Strongest category',
            esc(localize(w.strongest.name)),
            `${Math.round(w.strongest.rate * 100)}% of all possible points`,
            'wrapped-accent',
          )
        : '',
      w.weakest
        ? card(
            'Room to grow',
            esc(localize(w.weakest.name)),
            `${Math.round(w.weakest.rate * 100)}% of all possible points`,
          )
        : '',
      w.dailyBest ? card('Best Daily streak', fmt(w.dailyBest), 'days') : '',
      w.infinityBest ? card('Best Infinity streak', fmt(w.infinityBest), 'correct answers in a row') : '',
      w.achievements ? card('Achievements', fmt(w.achievements), 'unlocked') : '',
      w.duel
        ? card(
            'Duels',
            `${fmt(w.duel.wins)} / ${fmt(w.duel.played)}`,
            `wins · favourite: ${TIME_NAMES[w.duel.time] || 'Quick'} (rating ${fmt(w.duel.rating)})`,
          )
        : '',
    ].join(
      '',
    )}</div>${bars ? `<section class="wrapped-categories"><h2>Your categories</h2>${bars}</section>` : ''}<div class="hero-actions wrapped-actions">${button('wrapped-share', 'Share my Wrapped')}${button('stats', 'Statistics', 'btn ghost')}</div>`;
  }

  async function action(name) {
    if (name === 'wrapped-share') await share();
    else if (name === 'wrapped-retry') await load();
    else return false;
    return true;
  }

  return {
    view,
    load,
    action,
    year,
    clear() {
      data = null;
      error = '';
    },
  };
}
