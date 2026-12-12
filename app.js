import {cleanAuthReturn} from './assets/auth-return.js';
import {runtimeConfig} from './assets/runtime-config.js';
import {createDuelUI} from './assets/duel-ui.js';
import {createChallengeUI} from './assets/challenge-ui.js';
import {createWrappedUI} from './assets/wrapped-ui.js';
import {wrappedSeason} from './assets/wrapped.js';
import {challengeMode, HARDCORE, packs, packRejectReason, themedEntries} from './assets/themed-packs.js';
import {createReminderSettings, installServiceWorker} from './assets/reminders.js';
import {renderShareImage, shareResult} from './assets/share.js';
import {getLanguage, initLanguage, languageOptions, localize, saveLanguage, t} from './assets/i18n.js';
import {unpackLite} from './assets/pool-lite.js';
import {attachShortcuts} from './assets/shortcuts.js';
import {groupAnidleTags} from './assets/anidle-tags.js';
import {createDailyStats, percentileBelow} from './assets/daily-stats.js';
import {addZoomGame, canPlayZoom, createZoomSession, zoomPoint, zoomScale} from './assets/zoom.js';
import achievementCatalogue from './assets/achievement-catalogue.json' with {type: 'json'};
import {createCloudRuntime} from './assets/cloud-runtime.js';
import {readRoute, routeHash} from './assets/navigation.js';
import {privacyGate} from './assets/privacy-choice.js';
import {createPolicies, POLICY_PAGES} from './assets/policies.js';
import {createBugReport} from './assets/bug-report.js';
import {createAppearance} from './assets/appearance.js';
import {createStatistics, captureRound, recordActivity, snapshotRound} from './assets/statistics.js';
import {createFriends} from './assets/friends-ui.js';
import {avatarMarkup} from './assets/avatar.js';
import {catalogIndex} from './catalog.js';
import {createSocial} from './social-ui.js';
import {blurVideo, blurImage} from './assets/blur-media.js';
import {createCloudDaily} from './assets/cloud-daily.js';
import {fastSrc, recoverImage, warmImages} from './assets/fast-media.js';
import {nameMarkup, bannerClass, celebrate} from './assets/cosmetics.js';
import {
  CATEGORIES,
  LOOP_CATEGORIES,
  ZOOM,
  createSession,
  dayKey,
  totalScore,
  completedCount,
  canAdvance,
  commitRound,
  continueCategory,
  roundScore,
  matches,
  animeTitles,
  canonicalAnimeId,
  compareAnime,
  skipAnidle,
  clueTarget,
  poolCounts,
  practiceCategories,
  eligible,
  rng,
  summarizeAnidle,
  ARCHIVE_START,
  sameSeries,
  videoBounds,
  maskTitle,
  sessionCategories,
  sessionMax,
} from './core.js';
import {
  readState,
  writeState,
  setStateScope,
  loadPack,
  savePack,
  validatePack,
} from './storage.js';
const authReturn = cleanAuthReturn(location.href);
if (authReturn.changed) history.replaceState(history.state, '', authReturn.url);
initLanguage();
const symbolsKey = 'aniloop-anidle-symbols';
function symbolsOn() {
  return document.documentElement.classList.contains('anidle-symbols');
}
try {
  document.documentElement.classList.toggle('anidle-symbols', localStorage.getItem(symbolsKey) === '1');
} catch {}
await privacyGate();
const cloudMode = runtimeConfig.mode === 'supabase';
const cloud = cloudMode ? createCloudRuntime(runtimeConfig) : null;
let recoveryReturn = false,
  recoveryError = '';
if (cloud)
  try {
    recoveryReturn = (await cloud.start(authReturn.code)).recovery;
  } catch (error) {
    recoveryError = error.message;
  }
const app = document.querySelector('#app'),
  dialog = document.querySelector('#dialog');
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c],
  );
// The Japanese interface leads with the original (native) title; every other language with the English one.
const titlePair = (a) => {
  const english = a.englishTitle || a.alternativeTitle || a.title,
    japanese = a.japaneseTitle || a.title;
  return getLanguage() === 'ja' && a.japaneseTitle ? [japanese, english] : [english, japanese];
};
const titleMarkup = (a) => {
  const [main, other] = titlePair(a);
  return `<span class="anime-title">${esc(main)}${other !== main ? `<small class="anime-japanese-title">${esc(other)}</small>` : ''}</span>`;
};
const CATEGORY_ICONS = {
  zoom: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5M8 10h4m-2-2v4"/>',
  screenshot:
    '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  character: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  opening: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  ending: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M5 10l2 2M19 10l-2 2"/>',
  anidle:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="m14 17.5 2 2 4-4"/>',
};
/** Inline SVG icon for a category, coloured by the surrounding element. */
const catIcon = (id) =>
  `<svg class="cat-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CATEGORY_ICONS[id] || ''}</svg>`;
const fmt = (n) => Number(n).toLocaleString(getLanguage());
const button = (action, label, cls = 'btn', extra = '') =>
  `<button type="button" class="${cls}" data-action="${action}" ${extra.replace(/(aria-label|title)="([^"]+)"/g, (_, attr, value) => attr + '="' + localize(value) + '"')}>${localize(label)}</button>`;
const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
let hintJobs = [];
function hintResource(source, kind, window) {
  const id = 'hint-' + hintJobs.length;
  hintJobs.push({id, source, kind, window});
  return id;
}
// Share background preparation and explicit unlocks; UI IDs are not media identities.
const hintRequests = new Map();
function requestHint(job) {
  const spec = {
    source: job.source,
    kind: job.kind,
    ...(job.kind === 'opening' && job.window ? {window: job.window} : {}),
  };
  const key = JSON.stringify(spec);
  if (hintRequests.has(key)) return hintRequests.get(key);
  const task = (async () => {
    const response = cloudMode
      ? await communityAPI('/api/hints', spec)
      : await fetch('/api/hints', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(spec),
        });
    if (cloudMode) return response;
    if (!response.ok) {
      if ([404, 405, 501].includes(response.status)) {
        const error = new Error(
          'This server is outdated and cannot prepare hints. Restart it from the AniLoop folder with python3 server.py, then reload this page.',
        );
        error.outdated = true;
        throw error;
      }
      const detail = await response.json().catch(() => null);
      throw new Error(
        detail?.error ||
          'The media source could not be loaded. Retry the hint, or check its source in the media library.',
      );
    }
    return await response.json();
  })();
  hintRequests.set(key, task);
  task.catch(() => {
    if (hintRequests.get(key) === task) hintRequests.delete(key);
  });
  if (hintRequests.size > 32) hintRequests.delete(hintRequests.keys().next().value);
  return task;
}
// Static hosts (GitHub Pages) have no ffmpeg backend: blur in the browser instead.
const clientHints = cloudMode && runtimeConfig.videoHintsEnabled !== true;
function hintError(element, job, message) {
  const layout = element.closest('.video-hint-layout') || element.parentElement;
  if (!layout) return;
  element.closest('.media-player')?.querySelector('.hint-processing')?.remove();
  const windowNote = layout.querySelector('.video-window-note');
  if (windowNote) windowNote.textContent = 'Video hint unavailable. Full audio is still available.';
  const note = document.createElement('div');
  note.className = 'media-error hint-error';
  note.setAttribute('role', 'status');
  const text = document.createElement('p');
  text.textContent = (job.kind === 'cover' ? 'Cover hint: ' : 'Video hint: ') + message;
  const retry = document.createElement('button');
  retry.className = 'btn ghost small';
  retry.textContent = 'Retry hint';
  retry.addEventListener('click', () => render());
  note.append(text, retry);
  layout.append(note);
}
// The video clue buffers in the background from where it will start (the locked opening window), so
// unlocking it shows the clip almost at once instead of starting a large download then.
let warmVideoElement = null;
function warmVideo(source, range, locked) {
  if (!clientHints || !source || warmVideoElement?.dataset.source === source) return;
  dropWarmVideo();
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.dataset.source = source;
  video.addEventListener(
    'loadedmetadata',
    () => {
      try {
        video.currentTime = locked ? videoBounds(video.duration, range || {}).start : 0;
      } catch {
        /* the clue positions itself again when shown */
      }
    },
    {once: true},
  );
  video.src = source;
  warmVideoElement = video;
}
function dropWarmVideo() {
  if (!warmVideoElement) return;
  warmVideoElement.removeAttribute('src');
  warmVideoElement.load();
  warmVideoElement = null;
}
function takeWarmVideo(source) {
  const video = warmVideoElement;
  if (!video || video.dataset.source !== source || video.error) return null;
  warmVideoElement = null;
  return video;
}
function prepareClientHints() {
  for (const job of hintJobs) {
    let element = document.getElementById(job.id);
    if (!element || element.dataset.client) continue;
    const canvas = document.createElement('canvas');
    canvas.className = 'hint-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', element.getAttribute('aria-label') || element.alt || 'Blurred clue');
    if (job.kind === 'cover') {
      element.dataset.client = 'true';
      element.replaceWith(canvas);
      blurImage(job.source, canvas).catch((error) => hintError(canvas, job, error.message));
      continue;
    }
    const warm = takeWarmVideo(job.source);
    if (warm) {
      for (const {name, value} of [...element.attributes]) warm.setAttribute(name, value);
      element.replaceWith(warm);
      element = warm;
    }
    element.dataset.client = 'true';
    element.dataset.offset = '0';
    element.classList.add('hint-source');
    element.before(canvas);
    element.addEventListener(
      'loadedmetadata',
      () => element.closest('.media-player')?.querySelector('.hint-processing')?.remove(),
      {once: true},
    );
    element.addEventListener(
      'error',
      () => hintError(element, job, 'This clip could not be loaded. Full audio is still available.'),
      {once: true},
    );
    element.preload = 'auto';
    if (!warm) element.src = job.source;
    else if (element.readyState >= 1) element.closest('.media-player')?.querySelector('.hint-processing')?.remove();
    blurVideo(element, canvas);
    prepareVideo();
  }
}
async function prepareHints() {
  if (clientHints) {
    prepareClientHints();
    return;
  }
  const jobs = hintJobs,
    play = app.querySelector('button[data-action="media-toggle"]');
  if (play && jobs.some((j) => j.kind !== 'cover' && !document.getElementById(j.id)?.getAttribute('src')))
    play.disabled = true;
  await Promise.all(
    jobs.map(async (job) => {
      const element = document.getElementById(job.id);
      if (!element || element.getAttribute('src') || element.dataset.loading) return;
      element.dataset.loading = 'true';
      try {
        const result = await requestHint(job);
        if (!element.isConnected) return;
        element.src = result.url;
        element.dataset.offset = result.offset || 0;
        element.closest('.media-player')?.querySelector('.hint-processing')?.remove();
        if (element.matches('video')) {
          prepareVideo();
          if (play) play.disabled = false;
        }
      } catch (error) {
        if (!element.isConnected) return;
        const layout = element.closest('.video-hint-layout') || element.parentElement;
        element.closest('.media-player')?.querySelector('.hint-processing')?.remove();
        const windowNote = layout.querySelector('.video-window-note');
        if (windowNote) windowNote.textContent = 'Video hint unavailable. Full audio is still available.';
        // One full-width message for both failed resources; never squeeze errors into a cover.
        if (error.outdated) {
          if (layout.querySelector('.hint-server-error')) return;
          layout.querySelectorAll('.hint-error').forEach((note) => note.remove());
          const note = document.createElement('div');
          note.className = 'media-error hint-error hint-server-error';
          note.setAttribute('role', 'alert');
          const title = document.createElement('strong');
          title.textContent = 'Restart the local server';
          const text = document.createElement('p');
          text.textContent = error.message;
          note.append(title, text);
          if (layout.matches('.video-hint-layout')) {
            const audio = document.createElement('button');
            audio.className = 'btn secondary small';
            audio.dataset.action = 'music-mode:audio';
            audio.textContent = 'Continue with full audio';
            note.append(audio);
          }
          layout.prepend(note);
          return;
        }
        const note = document.createElement('div');
        note.className = 'media-error hint-error';
        note.setAttribute('role', 'status');
        const text = document.createElement('p');
        text.textContent = (job.kind === 'cover' ? 'Cover hint: ' : 'Video hint: ') + error.message;
        const retry = document.createElement('button');
        retry.className = 'btn ghost small';
        retry.textContent = 'Retry hint';
        retry.addEventListener('click', () => {
          layout.querySelectorAll('.hint-error').forEach((note) => note.remove());
          prepareHints();
        });
        note.append(text, retry);
        layout.append(note);
      } finally {
        delete element.dataset.loading;
      }
    }),
  );
}

let authProvider = cloudMode ? 'supabase' : 'local',
  supabaseEnabled = cloudMode;
const utcDay = () => new Date().toISOString().slice(0, 10);
let streaks = null;
let streakRequest = 0;
let streakCheckedDay = '';
const seenFreezes = new Map();
const dailyStreak = () => (streaks?.owner === currentUser?.id ? streaks?.daily : null);
function toastFreeze(owner, lastUse) {
  if (!lastUse?.id || !lastUse.streak || seenFreezes.get(owner) === lastUse.id) return;
  const key = 'aniloop-freeze-seen:' + owner;
  seenFreezes.set(owner, lastUse.id);
  try {
    if (localStorage.getItem(key) === lastUse.id) return;
    localStorage.setItem(key, lastUse.id);
  } catch {}
  toast(t('freeze.used', {count: fmt(lastUse.streak)}));
}
async function refreshStreaks() {
  const owner = currentUser?.id;
  if (!owner) return false;
  const request = ++streakRequest;
  streakCheckedDay = utcDay();
  try {
    const data = await communityAPI('/api/streaks');
    if (currentUser?.id !== owner || request !== streakRequest) return false;
    streaks = {...data, owner};
    toastFreeze(owner, data.daily.freeze?.lastUse);
    return true;
  } catch {
    return false;
  }
}
let achievementAccount = null;
let unlockedAchievements = {};
function setAchievements(ids) {
  const owner = currentUser?.id;
  if (!owner || !Array.isArray(ids) || !ids.length) return;
  if (achievementAccount !== owner) unlockedAchievements = {};
  achievementAccount = owner;
  const newItems = achievementCatalogue.filter(({id}) => ids.includes(id) && !unlockedAchievements[id]);
  if (!newItems.length) return;
  for (const {id} of newItems) unlockedAchievements[id] = new Date().toISOString();
  const shards = newItems.reduce((sum, item) => sum + item.shards, 0);
  toast(
    `Achievement unlocked: ${newItems.map((item) => item.name).join(', ')}${shards ? ` · +${fmt(shards)} Loop Shards` : ''}`,
  );
  if (shards)
    communityAPI('/api/rewards')
      .then(({rewards}) => {
        if (currentUser?.id === owner) social.setRewards(rewards);
      })
      .catch(() => {});
}
async function refreshAchievements(notify = false) {
  const owner = currentUser?.id;
  if (!owner) return;
  try {
    const {unlocked} = await communityAPI('/api/achievements');
    if (currentUser?.id !== owner) return;
    if (notify && achievementAccount === owner) setAchievements(Object.keys(unlocked));
    achievementAccount = owner;
    unlockedAchievements = unlocked;
  } catch {
    // Solo play can continue during a connection outage.
  }
}
function achievementsView() {
  const unlocked = achievementAccount === currentUser?.id ? unlockedAchievements : {};
  return `<section class="panel achievements" aria-label="Achievements"><h2>${t('achievements')}</h2>${currentUser ? '' : `<p class="subtle">${t('achievements.signin')}</p>`}<ul>${achievementCatalogue
    .map(
      (item) =>
        `<li class="${unlocked[item.id] ? 'unlocked' : 'locked'}"><div><strong>${esc(item.name)}</strong><span>${t(unlocked[item.id] ? 'achievements.unlocked' : 'achievements.locked')}</span></div><p>${esc(item.description)}</p>${item.shards ? `<small>◇ ${fmt(item.shards)} Loop Shards</small>` : ''}</li>`,
    )
    .join('')}</ul></section>`;
}
const MIN_MY_LIST = 20;
let myList = {owner: null, entries: [], categories: []};
let changingMyList = false;
let myListNote = '';
let myListError = '';
function setMyList(owner, ids) {
  const found = new Set(ids.map((id) => canonicalAnimeId(starter, id)));
  const entries = starter.anime.filter(({id}) => found.has(id));
  const signature = Math.floor(rng(entries.map(({id}) => id).join(','))() * 2 ** 32).toString(36);
  myList = {owner, entries, categories: practiceCategories(entries), key: 'my-list:' + signature};
}
async function refreshMyList() {
  const owner = currentUser?.id;
  if (!owner) return;
  myListNote = myListError = '';
  try {
    const {ids} = await communityAPI('/api/my-list');
    if (currentUser?.id === owner) setMyList(owner, ids);
  } catch {
    // The full pool remains available.
  }
}
function canUseMyList(mode) {
  return (
    myList.owner === currentUser?.id &&
    myList.entries.length >= MIN_MY_LIST &&
    (mode === 'infinity' ? myList.categories.length === CATEGORIES.length : myList.categories.length > 0)
  );
}
function myListSettings() {
  const count = myList.owner === currentUser?.id ? myList.entries.length : 0;
  const message =
    myListNote ||
    (count
      ? `${count} matched anime.${count < MIN_MY_LIST ? ' You need at least ' + MIN_MY_LIST + ' to play.' : ''}`
      : '');
  return `<section class="panel account-settings" id="my-list-settings"><h2>${t('mylist')}</h2><p class="subtle">${t('mylist.description', {count: MIN_MY_LIST})}</p><form class="account-form" data-my-list-form><div class="field"><label for="anilist-username">${t('mylist.username')}</label><input id="anilist-username" name="username" required maxlength="50" autocomplete="off"></div><div class="hero-actions"><button type="submit" class="btn secondary small"${changingMyList ? ' disabled' : ''}>${t('mylist.import')}</button>${count ? button('my-list-clear', 'Remove list', 'btn ghost small', changingMyList ? 'disabled' : '') : ''}</div></form>${myListError ? `<p class="account-error" role="alert">${esc(myListError)}</p>` : ''}<p class="subtle" role="status">${esc(message)}</p></section>`;
}
async function changeMyList(action, username) {
  const owner = currentUser?.id;
  if (!owner || changingMyList) return;
  changingMyList = true;
  myListError = '';
  myListNote = action === 'clear' ? 'Removing your list…' : t('mylist.importing');
  render();
  try {
    const {ids} = await communityAPI('/api/my-list', {action, username});
    if (currentUser?.id !== owner) return;
    setMyList(owner, ids);
    if (!ids.length) state.useMyList = false;
    myListNote =
      action === 'clear'
        ? t('mylist.removed')
        : `${myList.entries.length} matched anime.${myList.entries.length < MIN_MY_LIST ? ' You need at least ' + MIN_MY_LIST + ' to play.' : ''}`;
    persist();
  } catch (error) {
    if (currentUser?.id === owner) {
      myListNote = '';
      myListError = error.message;
    }
  } finally {
    changingMyList = false;
    if (view === 'account' && currentUser?.id === owner) render();
  }
}
function headerStreak() {
  if (!currentUser) return '';
  const streak = dailyStreak();
  const days = streak?.current ?? 0;
  const freezes = streak?.freeze?.owned || 0;
  const label = t('daily.streak', {
    days: fmt(days),
    unit: t(days === 1 ? 'day.one' : 'day.many'),
    status: streak?.atRisk ? t('risk') : '',
  });
  return `<span class="header-daily-streak${streak?.atRisk ? ' at-risk' : ''}" role="img" aria-label="${esc(label + ' · ' + t('freeze.header', {count: fmt(freezes)}))}" title="${esc(label)}"><span aria-hidden="true">🔥</span><strong aria-hidden="true">${fmt(days)}</strong><span class="header-freeze" aria-hidden="true">❄ ${fmt(freezes)}</span></span>`;
}
let accountChecked = false,
  currentUser = null,
  board = {scope: 'global', mode: 'infinity', period: 'all', entries: [], loading: false, error: ''},
  boardRequest = 0;
async function communityAPI(path, data) {
  const payload = await requestAPI(path, data);
  registerMasked(payload);
  return payload;
}
async function requestAPI(path, data) {
  if (cloudMode) return cloud.api(path, data);
  const response = await fetch(path, {
    method: data === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: data === undefined ? {} : {'Content-Type': 'application/json'},
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      payload?.error || 'Accounts need the current AniLoop server. Restart python3 server.py and use its printed URL.',
    );
  return payload;
}
function authDialog(mode = 'login') {
  if (mode === 'forgot' || mode === 'reset') {
    const reset = mode === 'reset';
    dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${reset ? t('auth.choose') : t('auth.reset')}</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div><p class="subtle">${reset ? t('auth.enter') : 'Enter your account email. Open the reset link in this same browser.'}</p><form data-community-form="${mode}" class="account-form">${reset ? `<div class="field"><label for="reset-password">${t('auth.new')}</label><input id="reset-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div><div class="field"><label for="reset-confirm">${t('confirm.password')}</label><input id="reset-confirm" name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div>` : `<div class="field"><label for="reset-email">${t('email')}</label><input id="reset-email" name="email" type="email" autocomplete="email" maxlength="254" required></div>`}<p class="account-error" role="alert" hidden></p><p class="account-message" role="status" hidden></p><button class="btn full" type="submit">${reset ? t('auth.update') : t('auth.send')}</button></form><div class="account-switch">${button('login', 'Back to sign in', 'text-button')}</div>`;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('input')?.focus();
    return;
  }
  const register = mode === 'register',
    cloud = authProvider === 'supabase';
  dialog.innerHTML = `<div class="dialog-head"><div><span class="mode-label">${cloud ? 'Supabase account' : 'Local account'}</span><h2 id="dialog-title">${register ? t('account.create.title') : t('account.welcome')}</h2></div>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div>${supabaseEnabled && !cloudMode ? `<div class="segmented account-providers" role="group" aria-label="Account provider">${button('auth-provider:supabase', 'Supabase account', cloud ? 'selected' : '')}${button('auth-provider:local', 'Existing local account', !cloud ? 'selected' : '')}</div>` : ''}<p class="subtle">${register ? 'Accounts are for adults aged 18 or over. Choose a public username. Your submitted scores will appear on the community leaderboard.' : t('auth.signin')}</p><form data-community-form="${mode}" class="account-form">${!cloud || register ? `<div class="field"><label for="account-username">${t('name')}</label><input id="account-username" name="username" autocomplete="username" minlength="3" maxlength="24" required placeholder="Your anime alias"></div>` : ''}${cloud ? `<div class="field"><label for="account-email">${t('email')}</label><input id="account-email" name="email" type="email" autocomplete="email" maxlength="254" required placeholder="you@example.com"></div>` : ''}<div class="field"><label for="account-password">${t('password')}</label><input id="account-password" name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" minlength="12" maxlength="128" required placeholder="At least 12 characters"></div>${register ? '<div class="field"><label for="account-confirm">Confirm password</label><input id="account-confirm" name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div><label class="delete-confirm"><input type="checkbox" name="adult" required> I am 18 years or older.</label><label class="delete-confirm"><input type="checkbox" name="privacy" required> I have read the <a href="#privacy" data-action="privacy">privacy policy</a> and accept the <a href="#terms" data-action="terms">terms of use</a>.</label>' : ''}<p class="account-error" role="alert" hidden></p><p class="account-message" role="status" hidden></p><button class="btn full" type="submit">${register ? 'Create account' : 'Sign in'}</button></form><div class="account-switch">${register ? 'Already have an account?' : 'New to AniLoop?'} ${button(register ? 'login' : 'register', register ? 'Sign in' : 'Create account', 'text-button')}</div><p class="subtle account-note">${cloudMode ? 'Your quiz progress and custom media stay in this browser. Your account, submitted scores, friends, rewards and rooms use Supabase.' : 'Solo progress stays on this browser.'} ${cloud ? 'Supabase stores your email and handles password authentication and email confirmation. Existing local accounts remain separate; they are not automatically migrated.' : 'No email is collected for local accounts; password recovery is not available.'} Read our <a href="#privacy" data-action="privacy">Privacy policy</a>, <a href="#cookies" data-action="cookies">Cookies & storage</a>, and <a href="#terms" data-action="terms">Terms of use</a> before creating an account. Contact <a href="mailto:dailyaniloop@gmail.com">dailyaniloop@gmail.com</a>.</p>`;
  if (cloudMode && !register)
    dialog
      .querySelector('.account-switch')
      .insertAdjacentHTML(
        'beforebegin',
        `<div class="account-switch">${button('forgot', 'Forgot password?', 'text-button')}</div>`,
      );
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input')?.focus();
}
function ownProfileUrl() {
  const u = shownUser();
  if (!u?.hasPicture) return null;
  return cloudMode ? u.pictureUrl : '/api/account/picture?v=' + (u.pictureVersion || 0);
}
function ownLook() {
  const user = shownUser(),
    rewards = social.rewards,
    slots = rewards?.slots || user?.slots;
  return {frame: rewards?.equipped || user?.frame, nameStyle: slots?.name, title: slots?.title, banner: slots?.banner};
}
// The last signed-in account is remembered on this device so a reload shows your name, frame and
// cosmetics at once instead of a guest flash while the server answers. The server stays authoritative.
const ACCOUNT_CACHE = 'aniloop-account-cache-v1';
let accountCache = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(ACCOUNT_CACHE) || 'null');
      return v?.user?.id ? v : null;
    } catch {
      return null;
    }
  })(),
  accountCacheText = '',
  adoptedLook = null;
function shownUser() {
  return currentUser || (cloudMode && !accountChecked && cloud?.signedIn ? accountCache?.user || null : null);
}
function rememberAccount() {
  if (!cloudMode || !accountChecked) return;
  try {
    if (!currentUser) {
      if (accountCache) {
        localStorage.removeItem(ACCOUNT_CACHE);
        accountCache = null;
        accountCacheText = '';
      }
      return;
    }
    const text = JSON.stringify({user: currentUser, rewards: social.rewards || accountCache?.rewards || null});
    if (text === accountCacheText || text.length > 60000) return;
    localStorage.setItem(ACCOUNT_CACHE, text);
    accountCacheText = text;
    accountCache = JSON.parse(text);
  } catch {}
}
function anidleSymbolsButton() {
  return button('anidle-symbols', t('anidle.symbols'), 'btn ghost small', 'aria-pressed="' + symbolsOn() + '"');
}
function languageSettings() {
  const options = languageOptions
    .map(
      ([code, label]) =>
        `<option value="${code}" lang="${code}"${getLanguage() === code ? ' selected' : ''}>${label}</option>`,
    )
    .join('');
  return `<section class="panel account-settings"><h2>${t('language')}</h2><div class="field"><label for="display-language">${t('language.note')}</label><select id="display-language">${options}</select></div>${anidleSymbolsButton()}</section>`;
}
function shortcutHelp() {
  const keys = [
    [t('keys.enter'), t('keys.submit')],
    ['1 / 2 / 3', t('keys.hint')],
    ['→ / N', t('keys.next')],
    [t('keys.escape'), t('keys.close')],
    ['?', t('keys.show')],
  ];
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${t('shortcuts')}</h2>${button('close-dialog', '×', '', 'aria-label="' + t('close') + '"')}</div><dl class="shortcut-list">${keys.map(([key, description]) => `<dt><kbd>${key}</kbd></dt><dd>${description}</dd>`).join('')}</dl>`;
  if (!dialog.open) dialog.showModal();
}
function accountView() {
  if (!currentUser)
    return `<section class="community-intro"><img class="community-logo" src="assets/mark.svg" alt="AniLoop original logo"><h1>${t('hub.start.account')}</h1><p>${t('hub.account.copy')}</p><div class="hero-actions">${button('register', 'Create account')}${button('login', 'Sign in', 'btn ghost')}</div></section>${languageSettings()}`;
  return `<section class="community-intro account-intro${bannerClass(ownLook())}"><span class="mode-label">${t('account.yours')}</span><h1>${nameMarkup(currentUser.username, ownLook(), esc)}</h1><p class="subtle">${currentUser.provider === 'supabase' ? `Loop account · Also signs you in to <a href="https://ohemida.github.io/GameLoop/">GameLoop</a> and <a href="https://ohemida.github.io/ToonLoop/">ToonLoop</a>` : 'Local account · Stored on this AniLoop server'}</p><p class="profile-infinity-streak">${t('infinity.best')} <strong>${fmt(infinityBest())}</strong></p></section><div class="account-customize">${appearance.accountSections()}</div>${languageSettings()}${myListSettings()}${reminders.view()}${achievementsView()}<section class="panel account-settings"><h2>${t('account')}</h2><p class="subtle">${t('account.public')} Your password is never stored in plain text. ${cloudMode ? 'Quiz progress and custom media stay on this browser.' : 'Solo games and custom media stay on this browser; room progress is shared on the server.'}</p><div class="hero-actions">${button('export-account', 'Download my account data', 'btn ghost small')}${button('logout', 'Sign out', 'btn ghost small')}</div></section><section class="panel account-danger"><h2>${t('account.delete')}</h2><p class="subtle">${currentUser.provider === 'supabase' ? 'Permanently removes your AniLoop profile, scores, friends, rewards, rooms and cloud save. If you also play GameLoop or ToonLoop, your Loop login and those accounts stay; otherwise the login is deleted too.' : 'Permanently removes your account, sessions, and all your leaderboard entries.'} Your local game progress remains on this device.</p><form data-community-form="delete" class="account-form"><div class="field"><label for="delete-password">${t('account.current.password')}</label><input id="delete-password" name="password" type="password" autocomplete="current-password" minlength="12" maxlength="128" required></div><label class="delete-confirm"><input type="checkbox" name="confirm" required> I want to permanently delete my account and scores.</label><p class="account-error" role="alert" hidden></p><button class="btn ghost" type="submit">Delete my account</button></form></section>`;
}
function currentShare() {
  const s = session();
  return shareResult(s, {
    day: isArchive() ? state.pastDay.day : s.mode === 'daily' ? cloudDaily.day || utcDay() : null,
    streak: dailyStreak()?.current ?? 0,
    practice: s.mode === 'daily' && !remoteDaily(),
    number: fmt,
    averageAnidle: currentDailyStats()?.anidle.averageGuesses,
  });
}
function dailyStatsDay() {
  if (isArchive()) return state.pastDay.original !== false ? state.pastDay.day : null;
  return remoteDaily() && cloudDaily.finished ? cloudDaily.day : null;
}
const fetchDailyStats = createDailyStats(communityAPI, (day) => {
  if (day === dailyStatsDay() && ['home', 'game'].includes(view)) render();
});
function currentDailyStats() {
  const day = dailyStatsDay();
  return day ? fetchDailyStats(day) : null;
}
function questionDailyStats(category, index, guesses) {
  const stats = currentDailyStats();
  const question = stats?.questions[category]?.[index];
  if (!question) return '';
  const got = t(question.any < 25 ? 'daily.stats.only' : 'daily.stats.got', {percent: fmt(question.any)});
  const average = category === 'anidle' ? stats.anidle.averageGuesses : null;
  const comparesGuesses = Number.isFinite(average)
    ? ' · ' + t('daily.stats.guesses', {yours: fmt(guesses || 0), average: fmt(average)})
    : '';
  return (
    '<p class="daily-compare"><span class="daily-compare-meter" aria-hidden="true"><i style="width:' +
    question.any +
    '%"></i></span><span>' +
    esc(got + comparesGuesses) +
    '</span></p>'
  );
}
function dailyOverall(session) {
  const stats = currentDailyStats();
  return stats
    ? '<p class="daily-compare">' +
        esc(
          t('daily.stats.beat', {
            percent: fmt(percentileBelow(stats, totalScore(session))),
          }),
        ) +
        '</p>'
    : '';
}
function shareActions() {
  return button('share', 'Share result', 'btn') + button('share-image', 'Download image', 'btn secondary small');
}
function scoreButton() {
  if (isLoop() || isArchive() || testMode || isMyList()) return '';
  const finished = completedCount(session()) === sessionCategories(session()).length;
  if (remoteDaily()) return finished ? '<span class="reward-claimed">✓ Saved to the leaderboard</span>' : '';
  if (cloudMode)
    return remoteInfinity() && finished && session().ranked
      ? `<span class="reward-claimed">✓ ${t('infinity.score.saved')}</span>`
      : '';
  if (remoteInfinity() && !session().games.zoom) return '';
  if (state.mode === 'daily') return '';
  const submitted = currentUser && session().submittedBy?.includes(currentUser.id);
  return finished
    ? button(
        'submit-score',
        submitted ? 'Score submitted' : 'Submit to leaderboard',
        'btn secondary',
        submitted ? 'disabled' : '',
      )
    : '';
}
function leaderboardView() {
  const duel = board.mode === 'duel',
    rankedChallenge = challengeMode(board.mode),
    independent = duel || rankedChallenge,
    friendsScope = !independent && board.scope === 'friends',
    entries = board.entries,
    ranked = entries.filter((e) => e.score !== null && e.score !== undefined),
    podium = ranked.slice(0, 3),
    rest = entries.filter((e) => !podium.includes(e)),
    scopeLocked = friendsScope && !currentUser;
  const seg = (prefix, items, current, label) =>
    `<div class="segmented" role="group" aria-label="${label}">${items.map(([id, text]) => button(prefix + id, text, current === id ? 'selected' : '', 'aria-pressed="' + (current === id) + '"')).join('')}</div>`;
  const you = (e) => e.isSelf || e.userId === currentUser?.id,
    pic = (e) => (cloudMode && you(e) ? ownProfileUrl() || e.pictureUrl : e.pictureUrl);
  const podiumCard = (e, place) =>
    `<article class="podium-card place-${place} ${you(e) ? 'is-you' : ''}${bannerClass(e)}"><span class="podium-medal" aria-label="Rank ${place}">${place}</span>${avatarMarkup(e.username, pic(e), esc, e.frame)}<h3 class="player-name-wrap">${nameMarkup(e.username, e, esc)}${you(e) ? '<span class="you-label">You</span>' : ''}</h3><strong>${fmt(e.score)}</strong><small>${fmt(e.rounds)} ${duel ? (e.rounds === 1 ? 'duel' : 'duels') : e.rounds === 1 ? 'round' : 'rounds'}</small></article>`;
  const row = (e) =>
    `<tr class="${you(e) ? 'your-rank' : ''}${bannerClass(e)}"><td><span class="rank-number">${e.rank ?? '—'}</span></td><td><span class="leaderboard-player">${avatarMarkup(e.username, pic(e), esc, e.frame)}<strong class="player-name-wrap">${nameMarkup(e.username, e, esc)}</strong>${you(e) ? '<span class="you-label">You</span>' : ''}</span></td><td class="ranking-score">${e.score === null || e.score === undefined ? '<span class="subtle">No round yet</span>' : `${fmt(e.score)}${duel ? '' : rankedChallenge ? '<small> / 40,000</small>' : `<small> / ${fmt(board.mode === 'infinity' ? 130000 : 100000)}</small>`}`}</td><td>${fmt(e.rounds || 0)}</td></tr>`;
  const empty = duel
    ? `<div class="leaderboard-empty"><h2>${t('board.no.duels')}</h2>${button('duel', 'Play a Duel', 'btn secondary small')}</div>`
    : friendsScope
      ? `<div class="leaderboard-empty"><span class="empty-rank">♧</span><h2>${entries.length > 1 ? 'Nobody has a result here yet.' : 'Add friends to start a rivalry.'}</h2><p>${entries.length > 1 ? 'Finish a round in this mode to take the first spot.' : 'Add friends by username on the Friends page. Their best rounds appear here next to yours.'}</p>${button('friends', 'Open Friends', 'btn secondary small')}</div>`
      : `<div class="leaderboard-empty"><span class="empty-rank">♧</span><h2>${t('board.open')}</h2><p>${t('board.empty.round')}</p></div>`;
  return `<section class="community-intro leaderboard-intro"><span class="mode-label">${friendsScope ? 'Friends leaderboard' : 'Community leaderboards'}</span><h1>${duel ? {quick: 'Quick', bullet: 'Bullet', long: 'Long'}[board.duelTime || 'quick'] + ' Duel rankings' : rankedChallenge ? rankedChallenge.name + ' rankings' : friendsScope ? 'You and your friends.' : 'Make your loop count.'}</h1><p>${duel ? 'Each time setting has its own Elo rating. Ranked by rating, then by wins.' : rankedChallenge ? 'Your best completed challenge.' : friendsScope ? 'Best round per player among you and your accepted friends.' : 'Best completed round per player. Ties use completed-round count, then earliest first result. Top 100 players are shown.'}</p></section><div class="leaderboard-toolbar">${
    independent
      ? ''
      : seg(
          'board-scope:',
          [
            ['global', 'Everyone'],
            ['friends', 'Friends'],
          ],
          board.scope,
          'Leaderboard scope',
        )
  }${seg(
    'board-mode:',
    [
      ['infinity', '∞ Infinity'],
      ['daily', 'Daily quiz'],
      ['duel', 'Duel'],
      ['challenges', 'Packs & Hardcore'],
    ],
    rankedChallenge ? 'challenges' : board.mode,
    'Leaderboard mode',
  )}${
    duel
      ? seg(
          'board-duel-time:',
          [
            ['quick', 'Quick · 30 s'],
            ['bullet', 'Bullet · 1 min'],
            ['long', 'Long · 3 min'],
          ],
          board.duelTime || 'quick',
          'Duel time',
        )
      : ''
  }${rankedChallenge ? `<div class="field"><label for="board-challenge">Challenge</label><select id="board-challenge">${[HARDCORE, ...packs.filter((pack) => pack.ranked)].map((mode) => `<option value="${esc(mode.id)}" ${board.mode === mode.id ? 'selected' : ''}>${esc(localize(mode.name))}</option>`).join('')}</select></div>` : ''}${independent ? '' : `<div class="field"><label for="board-period">${t('leaderboard.period')}</label><select id="board-period"><option value="all" ${board.period === 'all' ? 'selected' : ''}>${t('leaderboard.all')}</option><option value="week" ${board.period === 'week' ? 'selected' : ''}>${t('leaderboard.week')}</option><option value="today" ${board.period === 'today' ? 'selected' : ''}>${t('leaderboard.today')}</option></select></div>`}${button('board-refresh', 'Refresh', 'btn ghost small')}</div><section class="leaderboard-panel" aria-label="Player rankings" aria-busy="${board.loading}">${scopeLocked ? `<div class="leaderboard-empty"><span class="empty-rank">♧</span><h2>${t('board.friend.signin')}</h2><p>The friends leaderboard compares your best rounds with the players you added.</p>${button('login', 'Sign in', 'btn secondary small')}</div>` : board.loading ? `<p class="empty" role="status">${t('board.loading')}</p>` : board.error ? `<div class="media-error" role="alert">${esc(board.error)} ${button('board-refresh', 'Retry', 'btn ghost small')}</div>` : ranked.length ? `<div class="podium">${[podium[1], podium[0], podium[2]].map((e, i) => (e ? podiumCard(e, [2, 1, 3][i]) : '<div class="podium-spot" aria-hidden="true"></div>')).join('')}</div>${rest.length ? `<div class="leaderboard-table-wrap"><table class="leaderboard-table"><thead><tr><th scope="col">${t('leaderboard.rank')}</th><th scope="col">${t('leaderboard.player')}</th><th scope="col">${duel ? 'Elo rating' : 'Best round'}</th><th scope="col">${duel ? 'Duels' : 'Rounds'}</th></tr></thead><tbody>${rest.map(row).join('')}</tbody></table></div>` : ''}` : empty}</section>${independent || friendsScope ? '' : `<div class="leaderboard-join"><div><h2>${currentUser ? 'Your next round could be here.' : 'Give your score a name.'}</h2><p class="subtle">${currentUser ? 'Only completed rounds from the default media pool are eligible. Daily results are saved automatically.' : 'Create an account to submit results. You can keep playing as a guest.'}</p></div><div class="hero-actions">${currentUser ? scoreButton() || button('home', 'Play a round') : button('register', 'Create account')}</div></div>`}<p class="subtle leaderboard-note">${duel ? 'The server grades answers and updates ratings at the end of each Duel.' : 'The server recalculates every score from the answers, and daily results are graded on the server. Custom packs are excluded.'}</p>`;
}
async function loadLeaderboard() {
  const request = ++boardRequest;
  board.loading = true;
  board.error = '';
  if (view === 'leaderboard') render();
  try {
    if (board.mode !== 'duel' && !challengeMode(board.mode) && board.scope === 'friends' && !currentUser) {
      board.entries = [];
      return;
    }
    const data = await communityAPI(
      '/api/leaderboard?mode=' +
        board.mode +
        '&period=' +
        board.period +
        '&scope=' +
        board.scope +
        (board.mode === 'duel' ? '&time=' + (board.duelTime || 'quick') : ''),
    );
    if (request === boardRequest) board.entries = data.entries;
  } catch (error) {
    if (request === boardRequest) board.error = error.message;
  } finally {
    if (request === boardRequest) {
      board.loading = false;
      if (view === 'leaderboard') render();
    }
  }
}
async function publishScore() {
  if (testMode) return; // admin test rounds never reach the leaderboard
  if (!currentUser) {
    authDialog();
    return;
  }
  if (completedCount(session()) !== sessionCategories(session()).length) {
    toast('Complete every category first.');
    return;
  }
  if (session().submittedBy?.includes(currentUser.id)) return;
  const round = session(),
    userId = currentUser.id;
  const result = await communityAPI('/api/scores', {round});
  (round.submittedBy ??= []).push(userId);
  persist();
  render();
  toast('Score submitted: ' + fmt(result.score) + ' points.');
  if (view === 'leaderboard') loadLeaderboard();
}
async function submitCommunity(form) {
  const data = new FormData(form),
    mode = form.dataset.communityForm,
    error = form.querySelector('.account-error'),
    submit = form.querySelector('[type="submit"]');
  error.hidden = true;
  submit.disabled = true;
  if (cloudMode && (mode === 'forgot' || mode === 'reset')) {
    try {
      if (mode === 'forgot') {
        await cloud.requestPasswordReset(String(data.get('email') || '').trim());
        const message = form.querySelector('.account-message');
        message.hidden = false;
        message.textContent =
          'If an account exists for this email, a reset link will be sent. Open it in this same browser.';
      } else {
        if (data.get('password') !== data.get('confirm')) throw new Error('Your passwords do not match.');
        await cloud.updatePassword(String(data.get('password')));
        dialog.close();
        toast('Password updated.');
      }
    } catch (cause) {
      error.textContent = cause.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
    return;
  }
  try {
    if (cloudMode && currentUser && ['login', 'register'].includes(mode))
      await communityAPI('/api/account/save', {state});
    if (mode === 'delete') {
      await communityAPI('/api/account/delete', {password: data.get('password')});
      await reminders.clear().catch(() => {});
      currentUser = null;
      if (cloudMode) {
        setStateScope(null);
        state = readState();
        ensureSessions();
      }
      social.clear();
      friends.clear();
      cloudDaily.clear();
      cloudInfinity.clear();
      duelUI.clear();
      challengeUI.clear();
      go('account');
      toast('Account and leaderboard entries deleted.');
      return;
    }
    if (mode === 'register' && data.get('password') !== data.get('confirm'))
      throw new Error('Your passwords do not match.');
    if (mode === 'register' && (!data.get('adult') || !data.get('privacy')))
      throw new Error('Please confirm your age and the privacy policy.');
    const result = await communityAPI('/api/' + mode, {
      provider: cloudMode ? 'supabase' : authProvider,
      username: data.get('username'),
      email: data.get('email'),
      password: data.get('password'),
      ...(mode === 'register' || cloudMode
        ? {adultConfirmed: true, privacyAcknowledged: true, noticeVersion: '2026-11-24.5'}
        : {}),
    });
    if (result.requiresConfirmation) {
      authDialog('login');
      const message = dialog.querySelector('.account-message');
      message.hidden = false;
      message.textContent =
        'Check your email to confirm your account, then sign in here. No game profile is created until you sign in.';
      dialog.querySelector('#account-email').value = String(data.get('email') || '');
      return;
    }
    const previousUser = currentUser;
    currentUser = result.user;
    cloudInfinity.clear();
    if (cloudMode) await switchStateForUser(currentUser, previousUser);
    else if (remoteDaily()) await cloudDaily.load();
    await Promise.all([
      social.refresh(),
      refreshStreaks(),
      refreshAchievements(),
      refreshMyList(),
      reminders.refresh(),
    ]);
    dialog.close();
    render();
    if (view === 'friends') await friends.load();
    toast(
      mode === 'register'
        ? 'Account created. Welcome, ' + currentUser.username + '.'
        : 'Welcome back, ' + currentUser.username + '.',
    );
  } catch (cause) {
    error.textContent = cause.message;
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
}
let libraryPage = 1,
  libraryQuery = '',
  libraryCategory = 'all',
  libraryTimer,
  librarySort = 'az',
  libraryGenre = 'all',
  libraryDetail = null;
const LIBRARY_PAGE = 48,
  LIBRARY_SORTS = [
    ['az', 'A–Z'],
    ['score', 'Top rated'],
    ['new', 'Newest first'],
    ['old', 'Oldest first'],
  ];
let starter,
  pack,
  state = readState(),
  view = 'home',
  selected = null,
  editing = null,
  toastTimer;
const packKey = () => pack.key || 'custom';
const remoteDaily = () => (cloudMode || !!currentUser) && !social.active && state.mode === 'daily';
const localInfinityStarted = () =>
  Object.values(state.infinity?.games || {}).some(
    (game) => game.scores?.length || game.guesses?.length || game.hints?.length,
  );
const isMyList = () =>
  !!currentUser &&
  !duelUI.active() &&
  !challengeUI.active() &&
  !social.active &&
  ['infinity', 'loop'].includes(state.mode) &&
  !!state.useMyList &&
  canUseMyList(state.mode);
const remoteInfinity = () =>
  !testMode &&
  !!currentUser &&
  accountChecked &&
  !social.active &&
  !isMyList() &&
  state.mode === 'infinity' &&
  pack === starter &&
  !localInfinityStarted();
function practiceSaves() {
  const saved = state.myListPractice;
  if (saved?.key !== myList.key || saved?.owner !== myList.owner) {
    state.myListPractice = {owner: myList.owner, key: myList.key, loops: {}, loopStats: {}};
  }
  return state.myListPractice;
}
// Infinity rounds have six categories: the five main ones plus Zoom (when the pool has enough scenes).
function newInfinity(number, entries, key, previous = null, practice = false) {
  return addZoomGame(createSession('infinity', number, uid(), entries, key, previous, practice), entries);
}
function createLoopSession(id, number, previous) {
  const practice = isMyList();
  if (id === ZOOM.id)
    return createZoomSession(number, uid(), ids(), practice ? myList.key : packKey(), {
      previous,
      recent: state.recentScreenshotStills || [],
    });
  const next = createSession('loop', number, uid(), ids(), practice ? myList.key : packKey(), previous, practice);
  next.category = id;
  return next;
}
function practiceInfinity() {
  const saved = practiceSaves();
  saved.infinity ??= newInfinity(1, myList.entries, myList.key, null, true);
  // Rounds started before Zoom joined Infinity get it too.
  return addZoomGame(saved.infinity, myList.entries);
}
const infinityBest = () =>
  currentUser
    ? ((streaks?.owner === currentUser.id ? streaks.infinity?.best : null) ?? cloudInfinity.streak?.best ?? 0)
    : state.infinityStreak?.best || 0;
const infinityCurrent = () =>
  remoteInfinity()
    ? cloudInfinity.streak?.current || 0
    : (currentUser ? state.practiceInfinityStreak : state.infinityStreak)?.current || 0;
function recordInfinityAnswer(correct) {
  if (state.mode !== 'infinity' || social.active || remoteInfinity()) return;
  const key = currentUser ? 'practiceInfinityStreak' : 'infinityStreak';
  const record = (state[key] ??= {current: 0, best: 0});
  record.current = correct ? record.current + 1 : 0;
  record.best = Math.max(record.best, record.current);
}
const isArchive = () => !social.active && state.mode === 'archive' && !!state.pastDay?.session;
// Archive (past daily quizzes): on the live site the server picks them from the default pool.
const ids = () =>
  isMyList()
    ? myList.entries
    : duelUI.active() ||
        challengeUI.active() ||
        social.active ||
        remoteDaily() ||
        remoteInfinity() ||
        (isArchive() && state.pastDay.session.packKey === starter.key)
      ? starter.anime
      : pack.anime;
function animeLookup(entries) {
  const source =
    entries === starter?.anime || entries === myList?.entries ? starter : entries === pack?.anime ? pack : entries;
  return catalogIndex(source).byId;
}
// Ranked questions (hosted Daily, packs, Hardcore, Duels) arrive masked until answered: the server sends a
// placeholder id plus only the clues unlocked so far (cloud/mask.js). Those entries are looked up here first.
const maskedEntries = new Map();
// Sealed images come from the small aniloop-media function, which starts much faster than the API.
const mediaBase = String(
  runtimeConfig.mediaUrl ||
    (runtimeConfig.supabaseUrl
      ? runtimeConfig.supabaseUrl.replace(/\/$/, '') + '/functions/v1/aniloop-media'
      : runtimeConfig.functionUrl || ''),
).replace(/\/$/, '');
// If the media function cannot serve a sealed image, the main API still can: it opens the same tokens.
function retryMediaImage(img) {
  const src = img.getAttribute('src') || '';
  if (!mediaBase.endsWith('-media') || !src.startsWith(mediaBase + '/media/') || img.dataset.mediaRetry) return false;
  img.dataset.mediaRetry = '1';
  img.src = String(runtimeConfig.functionUrl || mediaBase.slice(0, -6)).replace(/\/$/, '') + src.slice(mediaBase.length);
  return true;
}
function withMediaBase(value) {
  if (typeof value === 'string') return value.startsWith('/media/') ? mediaBase + value : value;
  if (Array.isArray(value)) return value.map(withMediaBase);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withMediaBase(item)]));
  return value;
}
function registerMasked(payload, depth = 0) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || depth > 3) return;
  if (payload.maskedMedia && typeof payload.maskedMedia === 'object')
    for (const [id, entry] of Object.entries(payload.maskedMedia)) maskedEntries.set(id, withMediaBase(entry));
  for (const [key, value] of Object.entries(payload))
    if (key !== 'maskedMedia' && value && typeof value === 'object') registerMasked(value, depth + 1);
}
const anime = (id) => maskedEntries.get(id) || animeLookup(ids()).get(id);
const packEntries = new Map();
function challengeEntries(mode) {
  if (!packEntries.has(mode.id)) packEntries.set(mode.id, themedEntries(starter.anime, mode.filters));
  return packEntries.get(mode.id);
}
function rejectedPackTitle(value, mode) {
  const entries = catalogIndex(starter).matchingTitles(value);
  if (!entries.length || catalogIndex(challengeEntries(mode)).matchingTitles(value).length) return null;
  const {filters} = mode;
  const reason = packRejectReason(entries[0], filters);
  if (reason === 'year') {
    const key = filters.yearMin === undefined ? 'before' : filters.yearMax === undefined ? 'after' : 'range';
    return {entry: entries[0], reason: t('pack.reject.' + key, {from: filters.yearMin, to: filters.yearMax})};
  }
  if (reason === 'ids') return {entry: entries[0], reason: t('pack.reject.ids')};
  const values = new Intl.ListFormat(getLanguage(), {type: 'disjunction'}).format(filters[reason]);
  return {entry: entries[0], reason: t('pack.reject.' + reason, {values})};
}
const cat = (id) => LOOP_CATEGORIES.find((c) => c.id === id);
function loopCategoryAvailable(id) {
  if (id === ZOOM.id) return canPlayZoom(ids());
  return !isMyList() || myList.categories.includes(id);
}
const isLoop = () => !social.active && state.mode === 'loop';
// Category loop: endless rounds of a single category (3 questions each, Anidle 1 game).
function loopSession(id = selected || state.loopCategory) {
  if (!cat(id)) id = 'screenshot';
  const practice = isMyList();
  if (!loopCategoryAvailable(id)) id = practice ? myList.categories[0] : 'screenshot';
  const loops = practice ? practiceSaves().loops : (state.loops ??= {});
  let s = loops[id];
  if ((!practice && !validSession(s)) || s?.category !== id) {
    s = createLoopSession(id, 1);
    loops[id] = s;
  }
  return s;
}
function loopStats(id) {
  const stats = isMyList() ? practiceSaves().loopStats : (state.loopStats ??= {});
  return (stats[id] ??= {rounds: 0, best: 0, total: 0});
}
function nextLoop() {
  const id = selected || state.loopCategory,
    old = loopSession(id);
  if (!old.games[id].done) {
    toast('Finish this loop round first.');
    return false;
  }
  const loops = isMyList() ? practiceSaves().loops : state.loops;
  loops[id] = createLoopSession(id, old.number + 1, old);
  persist();
  return true;
}
const session = () =>
  social.active
    ? social.session
    : state.mode === 'daily'
      ? remoteDaily()
        ? cloudDaily.session || cloudDaily.placeholder
        : state.daily
      : state.mode === 'loop'
        ? loopSession()
        : isArchive()
          ? state.pastDay.session
          : isMyList()
            ? practiceInfinity()
            : remoteInfinity()
              ? cloudInfinity.session || cloudInfinity.placeholder
              : state.infinity;
function toast(message) {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 5500);
}
let cloudSaveTimer;
function persist() {
  if (testMode) return;
  try {
    state.savedAt = Date.now();
    writeState(state);
    if (cloudMode && currentUser) {
      clearTimeout(cloudSaveTimer);
      cloudSaveTimer = setTimeout(() => communityAPI('/api/account/save', {state}).catch(() => {}), 1200);
    }
  } catch {
    toast('Storage is full or blocked. Progress will be lost when you reload.');
  }
}
async function switchStateForUser(user, previous = currentUser) {
  if (!cloudMode) return;
  const wantDaily = remoteDaily();
  clearTimeout(cloudSaveTimer);
  setStateScope(user?.id || null);
  let local = readState();
  if (user) {
    try {
      const cloudSave = await communityAPI('/api/account/save');
      if (cloudSave.state && Number(cloudSave.savedAt) > Number(local.savedAt || 0)) local = cloudSave.state;
    } catch (error) {
      if (!/not found|no cloud save/i.test(error.message))
        toast('Cloud save is offline; this device copy remains available.');
    }
  }
  state = local || {};
  ensureSessions();
  if (wantDaily && user) state.mode = 'daily';
  testDaily = false;
  cloudDaily.setMode('daily');
  if (user && remoteDaily()) await cloudDaily.load();
}
function validSession(s) {
  const categories =
    s?.mode === 'loop' && s.category === ZOOM.id ? [ZOOM] : s?.games?.zoom ? [...CATEGORIES, ZOOM] : CATEGORIES;
  return (
    s?.version === 2 &&
    s.packKey === packKey() &&
    categories.every((c) => {
      const g = s.games?.[c.id];
      return (
        g &&
        Array.isArray(g.questions) &&
        g.questions.length === c.rounds &&
        Array.isArray(g.scores) &&
        Array.isArray(g.answers) &&
        Array.isArray(g.hints) &&
        Array.isArray(g.guesses) &&
        Number.isInteger(g.index) &&
        g.index >= 0 &&
        g.index < c.rounds &&
        g.questions.flat().every((id) => anime(id))
      );
    })
  );
}
function archive(s) {
  if (!s || !Object.values(s.games || {}).some((g) => g.scores?.length)) return;
  state.history ??= [];
  const key = `${s.mode}:${s.seed}`;
  if (state.history.some((r) => r.key === key)) return;
  captureRound(state, s, pack.name);
  state.history.unshift({...snapshotRound(s, pack.name), key});
  state.history = state.history.slice(0, 100);
}
function ensureSessions() {
  if (packKey() === 'expanded-pool-v3') {
    for (const key of ['daily', 'infinity']) {
      const prior = state[key];
      if (
        prior?.version === 2 &&
        prior.packKey === 'real-pool-v2' &&
        CATEGORIES.every((c) => prior.games?.[c.id]?.questions?.flat().every((id) => anime(id)))
      ) {
        prior.packKey = packKey();
        if (key === 'daily') prior.seed = `${utcDay()}:${packKey()}`;
      }
    }
  }
  state.version = 1;
  state.history = Array.isArray(state.history) ? state.history : [];
  if (state.pastDay && !validPastDay(state.pastDay)) delete state.pastDay;
  state.mode =
    ['daily', 'loop'].includes(state.mode) || (state.mode === 'archive' && state.pastDay) ? state.mode : 'infinity';
  state.loops = state.loops && typeof state.loops === 'object' ? state.loops : {};
  for (const [id, loop] of Object.entries(state.loops)) if (!cat(id) || !validSession(loop)) delete state.loops[id];
  if (!cat(state.loopCategory)) state.loopCategory = 'screenshot';
  if (!validSession(state.daily) || state.daily.seed !== `${utcDay()}:${packKey()}`) {
    if (validSession(state.daily)) archive(state.daily);
    state.daily = createSession('daily', utcDay(), `${utcDay()}:${packKey()}`, pack.anime, packKey());
  }
  if (state.infinity && !validSession(state.infinity)) archive(state.infinity);
  if (!validSession(state.infinity)) state.infinity = newInfinity(1, pack.anime, packKey());
  // Rounds started before Zoom joined Infinity get it too.
  else addZoomGame(state.infinity, pack.anime);
  persist();
}
function stopAudio() {
  app.querySelectorAll('video,audio').forEach((m) => m.pause());
}
function questionFrames(g, roundIndex = g.index) {
  const a = anime(g.questions[roundIndex]);
  return (g.frames?.[roundIndex]?.length ? g.frames[roundIndex] : a.screenshots.map((_, i) => i)).map(
    (i) => a.screenshots[i],
  );
}
function rememberScreenshots(game) {
  const shots = questionFrames(game).slice(0, 1 + Number(game.hints.includes(1)) + Number(game.hints.includes(2)));
  const seen = new Set((state.recentScreenshotStills || []).filter((url) => !shots.includes(url)));
  for (const shot of shots) if (shot) seen.add(shot);
  state.recentScreenshotStills = [...seen].slice(-27);
}
function questionCharacter(g, index, roundIndex = g.index) {
  const a = anime(g.questions[roundIndex][index]),
    ref = g.characterRefs?.[roundIndex]?.[index],
    c = a.characters?.find((c) => c.id === ref);
  return c ? {...a, character: c.name, characterAliases: c.aliases, characterImage: c.image} : a;
}
function categorySummary(g) {
  const total = g.scores.reduce((a, b) => a + b, 0);
  return `<div class="category-score"><span>${cat(selected).name} complete</span><strong>${fmt(total)}</strong><span>of ${fmt(cat(selected).max)} points</span>${button('share', '↗', 'share-button', 'aria-label="Share result"') + button('share-image', '↓', 'share-button', 'aria-label="Download result image"')}</div>${!isLoop() ? `<div class="loop-next-top">${nextCategoryButton()}</div>` : ''}${isLoop() ? `<div class="loop-next-top">${button('loop-next', '⟳ Next loop round')}<span class="subtle">Round ${session().number} done · next round has new questions</span></div>` : ''}<div class="round-results">${g.questions
    .map((q, r) => {
      const a = selected === 'character' ? null : anime(q),
        m = a?.[selected],
        level = g.levels?.[r] || 'Mix';
      return `<article class="round-result"><div class="round-result-top"><h3>Question ${r + 1} <span class="difficulty ${level.toLowerCase()}">${localize(level)}</span></h3><strong>${fmt(g.scores[r])} points</strong></div>${
        selected === 'character'
          ? `<div class="result-characters">${q
              .map((_, i) => {
                const c = questionCharacter(g, i, r),
                  answer = g.answers[r]?.entries?.[i];
                return `<div><img ${fastSrc(c.characterImage, 320, esc)} alt="${esc(c.character)}">${characterFeedback(c, answer)}</div>`;
              })
              .join('')}</div>`
          : `<div class="result-anime">${a.cover ? `<img class="result-cover" ${fastSrc(a.cover, 320, esc)} alt="Cover">` : ''}<div><h3>${titleMarkup(a)}</h3><p class="subtle">${a.year || ''}${m?.song ? ' · ' + esc(m.song) : ''}${m?.artist ? ' · ' + esc(m.artist) : ''}</p>${
              selected === 'screenshot' || selected === ZOOM.id
                ? `<div class="result-thumbs">${questionFrames(g, r)
                    .map((src, i) =>
                      button(
                        `enlarge-scene:${r}:${i}`,
                        `<img ${fastSrc(src, 640, esc)} alt="">`,
                        'scene-zoom',
                        `aria-label="Enlarge scene ${i + 1} of question ${r + 1}"`,
                      ),
                    )
                    .join('')}</div>`
                : m?.audio
                  ? `<audio controls preload="none" src="${esc(m.audio)}" aria-label="${esc(m.song || 'Music clip')}"></audio>`
                  : ''
            }</div></div>`
      }${questionDailyStats(selected, r, g.guesses.length)}</article>`;
    })
    .join(
      '',
    )}</div><div class="summary-actions">${isLoop() ? `${button('loop-next', '⟳ Next loop round')}${button('home', 'Back to overview', 'btn ghost')}${loopSummary(selected)}` : `${nextCategory() ? nextCategoryButton() : ''}${button('home', 'Back to overview', nextCategory() ? 'btn ghost' : 'btn')}${state.mode === 'infinity' ? nextButton('btn secondary') : ''}`}</div>`;
}
function loopSummary(id) {
  const stats = loopStats(id);
  return stats.rounds
    ? `<p class="subtle loop-stats">${fmt(stats.rounds)} loop ${stats.rounds === 1 ? 'round' : 'rounds'} · best ${fmt(stats.best)} · average ${fmt(Math.round(stats.total / stats.rounds))} / ${fmt(cat(id).max)}</p>`
    : '';
}
function characterFeedback(a, r) {
  return `<div class="character-feedback"><p class="field-result ${r?.character ? 'correct' : 'incorrect'}"><span aria-label="Name ${r?.character ? 'correct' : 'incorrect'}">${r?.character ? '✓' : '✕'}</span><strong>${esc(a.character)}</strong></p><p class="field-result ${r?.anime ? 'correct' : 'incorrect'}"><span aria-label="Anime ${r?.anime ? 'correct' : 'incorrect'}">${r?.anime ? '✓' : '✕'}</span>${titleMarkup(a)}</p><span class="subtle">${fmt((r?.character ? 2000 : 0) + (r?.anime ? 500 : 0))} / 2,500 points</span></div>`;
}
function anidleClues(g, target) {
  const cover = `<div class="clue-cover"><img id="${hintResource(target.cover, 'cover')}" alt="Blurred anime cover"></div>`;
  return `<section class="anidle-clue-panel" aria-label="Anidle clues"><h2>${t('clues')}</h2><div class="clue-panel-content">${cover}<div class="clue-panel-text"><h3>${t('anidle.synopsis')}</h3><p class="synopsis-clue ${g.attempt < 18 ? 'locked' : ''}" ${target.masked ? '' : `data-synopsis-id="${esc(target.id)}"`}>${g.attempt >= 18 ? esc(synopsisText(target)) : `Unlocks in ${18 - g.attempt} guesses`}</p><h3>${t('anidle.popular')}</h3><p class="popular-character-clue ${g.attempt < 22 ? 'locked' : ''}">${g.attempt >= 22 ? esc(target.popularCharacter) : `Unlocks in ${22 - g.attempt} guesses`}</p></div></div></section>`;
}
function anidleSummaryView(g, target) {
  const entries = ids();
  const data = summarizeAnidle(g.guesses, entries, target, animeLookup(entries));
  const range = (b) =>
    b.exact !== null
      ? [String(b.exact), 'hit']
      : b.lower !== null && b.upper !== null
        ? [b.lower === b.upper ? String(b.lower) : `${b.lower}–<wbr>${b.upper}`, b.lower === b.upper ? 'hit' : 'near']
        : b.lower !== null
          ? [`≥ ${b.lower}`, 'near']
          : b.upper !== null
            ? [`≤ ${b.upper}`, 'near']
            : ['?', 'unknown'];
  const one = (list) => (list.length ? [list.map(esc).join(' / '), 'hit'] : ['?', 'unknown']);
  const cell = ([value, stateName], key) => `<td>${anidleCellLabel(key)}${anidlePill(value, stateName)}</td>`;
  return `<tbody id="anidle-summary" class="anidle-known-row" ${state.showSummary === false ? 'hidden' : ''}><tr><th scope="row"><span class="known-label">${t('anidle.known')}</span></th>${cell(range(data.year), 'year')}${cell(one(data.studios), 'studio')}${cell(one(data.sources), 'source')}${cell(range(data.score), 'rating')}<td>${anidleCellLabel('genres')}${anidleChipList(data.genres.map((t) => [t, 'hit']))}</td><td>${anidleCellLabel('tags')}${anidleChipList(
    data.tags.map((t) => [t.value, t.match === 'primary' ? 'hit' : 'near']),
  )}</td></tr></tbody>`;
}
/** Paints the played / chosen part of a range slider (read by CSS as --fill). */
function fillRange(input) {
  const min = Number(input.min || 0),
    max = Number(input.max || 100),
    pct = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', pct.toFixed(1) + '%');
}
function prepareVideo() {
  const video = app.querySelector('.quiz-video');
  if (!video) return;
  const kind = selected,
    g = session().games[kind],
    media = anime(g.questions[g.index])[kind],
    locked = kind === 'opening';
  const seek = app.querySelector('#video-seek'),
    volume = app.querySelector('#video-volume'),
    time = app.querySelector('#video-time'),
    play = app.querySelector('button[data-action="media-toggle"]');
  let bounds = {start: 0, end: 0},
    correcting = false;
  const clock = (v) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
  const constrain = () => {
    if (correcting || !video.dataset.positioned || !locked) return;
    const position = video.currentTime;
    if (position < bounds.start - 0.015 || position >= bounds.end) {
      correcting = true;
      if (position >= bounds.end) video.pause();
      video.currentTime = position < bounds.start ? bounds.start : Math.max(bounds.start, bounds.end - 0.04);
      correcting = false;
    }
  };
  const update = () => {
    constrain();
    if (Number.isFinite(video.duration)) {
      seek.value = String(
        Math.max(0, Math.min(1000, ((video.currentTime - bounds.start) / (bounds.end - bounds.start)) * 1000)),
      );
      fillRange(seek);
      time.textContent =
        clock(video.currentTime + Number(video.dataset.offset || 0)) +
        ' / ' +
        clock(bounds.end + Number(video.dataset.offset || 0));
    }
    play.textContent = video.paused ? '▶' : 'Ⅱ';
    play.setAttribute('aria-label', video.paused ? 'Play video' : 'Pause video');
  };
  video.volume = Number(volume.value);
  fillRange(volume);
  const ready = () => {
    if (!video.dataset.positioned && Number.isFinite(video.duration)) {
      try {
        bounds =
          video.dataset.client && locked
            ? videoBounds(video.duration, media.videoWindow || {})
            : {start: 0, end: video.duration};
      } catch {
        bounds = {start: 0, end: video.duration};
      }
      video.dataset.windowStart = bounds.start;
      video.dataset.windowEnd = bounds.end;
      video.currentTime = bounds.start;
      video.dataset.positioned = 'true';
      const note = app.querySelector('.video-window-note');
      if (note)
        note.textContent = `Locked video window: ${clock(bounds.start + Number(video.dataset.offset || 0))} – ${clock(bounds.end + Number(video.dataset.offset || 0))}`;
      update();
    }
  };
  video.addEventListener('loadedmetadata', ready);
  video.addEventListener('timeupdate', update);
  video.addEventListener('seeking', constrain);
  video.addEventListener('play', () => {
    if (locked && video.currentTime >= bounds.end - 0.1) video.currentTime = bounds.start;
    update();
  });
  video.addEventListener('pause', update);
  if (video.requestVideoFrameCallback) {
    const frame = () => {
      constrain();
      if (video.isConnected) video.requestVideoFrameCallback(frame);
    };
    video.requestVideoFrameCallback(frame);
  }
  if (video.readyState >= 1) ready();
}
// Top bar: related pages share one entry and switch with tabs on the page, like the Shop's own tabs.
const NAV_GROUPS = [
  {label: 'Overview', pages: [['home', 'Overview']]},
  {label: 'Statistics', pages: [['stats', 'Statistics']]},
  {label: 'Leaderboards', pages: [['leaderboard', 'Leaderboards']]},
  {
    label: 'Multiplayer',
    pages: [
      ['rooms', 'Party rooms'],
      ['duel', 'Duels'],
    ],
  },
  {label: 'Friends', pages: [['friends', 'Friends']]},
  {
    label: 'Shop',
    pages: [
      ['appearance', 'Shop'],
      ['rewards', 'Daily rewards'],
    ],
  },
];
const navMemory = {};
function navGroup() {
  const page = view === 'room' ? 'rooms' : view;
  return NAV_GROUPS.find(({pages}) => pages.some(([id]) => id === page));
}
function subnav() {
  const group = navGroup();
  if (!group || group.pages.length < 2) return '';
  const page = view === 'room' ? 'rooms' : view;
  navMemory[group.label] = page;
  return `<nav class="appearance-tabs page-subnav" aria-label="${esc(localize(group.label))}">${group.pages
    .map(([id, label]) =>
      button(id, localize(label), id === page ? 'selected' : '', id === page ? 'aria-current="page"' : ''),
    )
    .join('')}</nav>`;
}
function shell(content) {
  const s = session(),
    count = completedCount(s);
  return `<header class="sidebar" data-view="${view}"><div class="header-inner"><a class="brand" href="#" data-action="home"><img src="assets/mark.svg" alt="">Ani<span>Loop</span></a><span class="sidebar-caption">Your anime quiz</span><nav aria-label="categories">${(isLoop()
    ? CATEGORIES
    : sessionCategories(s)
  )
    .map((c) => {
      const loop = isLoop(),
        ls = loop ? state.loops?.[c.id] : s,
        g = ls?.games[c.id];
      const status = !g
        ? 'Start a loop'
        : loop
          ? `Round ${ls.number} · ${g.done ? 'complete' : g.scores.length + ' / ' + c.rounds}`
          : g.done
            ? fmt(g.scores.reduce((a, b) => a + b, 0)) + ' points'
            : g.scores.length
              ? g.scores.length + ' / ' + c.rounds + ' questions'
              : 'Ready to play';
      return button(
        `play:${c.id}`,
        `<span class="nav-icon">${catIcon(c.id)}</span><span>${localize(c.name)}<small>${status}</small></span><span class="nav-check">${loop ? (g ? '⟳' : '') : g.done ? '✓' : ''}</span>`,
        view === 'game' && selected === c.id ? 'active' : '',
      );
    })
    .join('')}</nav><div class="sidebar-links">${NAV_GROUPS.map(({label, pages}) => {
    const active = navGroup()?.pages === pages;
    // Return to the group's last visited page.
    const target = pages.some(([id]) => id === navMemory[label]) ? navMemory[label] : pages[0][0];
    return button(target, localize(label), active ? 'active' : '');
  }).join(
    '',
  )}${currentUser?.isAdmin ? '<a class="admin-nav-link" href="admin.html">Admin</a>' : ''}</div>${sidebarProgress(s, count)}${social.sidebar()}<div class="header-end">${headerStreak()}<button type="button" class="account-entry" data-action="account" aria-label="${shownUser() ? esc(t('account.settings', {username: shownUser().username})) : t('sign.in.create')}" title="${shownUser() ? esc(shownUser().username) + ' · Account settings' : 'Sign in / create account'}">${avatarMarkup(shownUser()?.username, ownProfileUrl(), esc, ownLook().frame, {variant: 'avatar', initials: shownUser() ? undefined : 'You'})}${shownUser() ? '<span class="account-gear" aria-hidden="true">⚙</span>' : `<span class="account-signin">${t('sign.in')}</span>`}</button>${button('help', '?', 'help-icon', 'aria-label="Open game rules"')}</div></div></header><main class="page" id="main">${subnav()}${content}</main><footer class="footer"><span>AniLoop · Personal project in Austria</span><span>${duelUI.active() ? 'Duel progress saved on the server' : social.active ? 'Room progress saved on the server' : remoteDaily() ? 'Daily progress saved on your account' : 'Solo progress saved on this device'}</span><span class="policy-footer-links footer-help-links"><a href="#library" data-action="library">Media pool</a><a href="#bug-report" data-action="bug-report">Report a bug</a><a href="#privacy" data-action="privacy">Privacy &amp; legal</a><a href="#support" data-action="support">Support us</a></span><span class="policy-footer-links">More Loops: <a href="https://ohemida.github.io/GameLoop/">GameLoop</a><a href="https://ohemida.github.io/ToonLoop/">ToonLoop</a></span></footer>`;
}
function sidebarProgress(s, count) {
  if (isLoop()) {
    const id = selected || state.loopCategory,
      c = cat(id),
      g = s.games[id],
      points = g.scores.reduce((a, b) => a + b, 0),
      stats = loopStats(id);
    return `<div class="sidebar-progress"><div><span>⟳ ${esc(localize(c.name))} loop</span><strong>${fmt(points)}</strong></div><div class="progress-track"><i style="width:${Math.round((g.scores.length / c.rounds) * 100)}%"></i></div><p>Round ${s.number} · ${g.scores.length} of ${c.rounds} ${c.rounds === 1 ? 'game' : 'questions'}${stats.rounds ? ` · best ${fmt(stats.best)}` : ''}</p>${nextButton('btn full small')}</div>`;
  }
  return `<div class="sidebar-progress"><div><span>${social.active ? (social.room.mode === 'coop' ? '∞ Co-op' : '♧ Party') : state.mode === 'infinity' ? '∞ Infinity' : isArchive() ? 'Archive · ' + esc(prettyDay(state.pastDay.day)) : 'Daily quiz'}</span><strong>${fmt(totalScore(s))}</strong></div><div class="progress-track"><i style="width:${Math.round((count / sessionCategories(s).length) * 100)}%"></i></div><p>${count} of ${sessionCategories(s).length} categories complete</p>${state.mode === 'infinity' ? nextButton('btn full small') : ''}</div>`;
}
function modeToolbar() {
  // Four main modes only. My List (an Infinity/Category filter) and the Archive (past Dailies)
  // are secondary controls next to the round info, so the bar stays short.
  const dailyView = state.mode === 'daily' || view === 'archive' || isArchive();
  const modes = [
    ['mode-infinity', '∞ Infinity', state.mode === 'infinity' && view !== 'archive' && view !== 'challenge'],
    ['mode-loop', '⟳ Category loop', state.mode === 'loop' && view !== 'archive' && view !== 'challenge'],
    ['mode-daily', t('daily'), dailyView && view !== 'challenge'],
    ['challenge', 'Packs & Hardcore', view === 'challenge'],
  ];
  const loopCat = cat(selected || state.loopCategory);
  const listMode = ['infinity', 'loop'].includes(state.mode) && !social.active && view !== 'archive';
  const extra = listMode
    ? button(
        'my-list-toggle',
        (isMyList() ? '✓ ' : '') + t('mylist'),
        'toolbar-chip' + (isMyList() ? ' selected' : ''),
        'aria-pressed="' + isMyList() + '" title="Only use anime from your AniList"',
      )
    : dailyView
      ? button(
          'archive',
          '🗓 ' + t('archive'),
          'toolbar-chip' + (view === 'archive' ? ' selected' : ''),
          'title="Play past daily quizzes"',
        )
      : '';
  const info =
    view === 'archive'
      ? 'Practice · not on the leaderboard'
      : state.mode === 'infinity'
        ? `Round <strong>${session().number}</strong> · No time limit${isMyList() ? ' · My List practice' : ''}`
        : state.mode === 'loop'
          ? view === 'game'
            ? `${esc(loopCat.name)} loop · Round <strong>${session().number}</strong>`
            : 'Endless rounds of one category'
          : isArchive()
            ? `${esc(prettyDay(state.pastDay.day))} · ${state.pastDay.original === false ? 'rebuilt questions' : 'practice, not on the leaderboard'}`
            : `${testDaily ? '<strong>Test Daily</strong> · random questions, not scored' : `${(cloudDaily.day || utcDay()) + ' (UTC)'} · <span id="countdown"></span>`}${
                cloudMode && currentUser?.isAdmin
                  ? ` · ${button('daily-test', testDaily ? 'Back to real Daily' : 'Test Daily (admin)', 'link-button')}${testDaily ? ' · ' + button('daily-test-new', 'New test', 'link-button') : ''}`
                  : ''
              }`;
  // Admins: test Infinity and Category loops without saving anything.
  const testChip =
    currentUser?.isAdmin && ['infinity', 'loop'].includes(state.mode) && !social.active
      ? button(
          'admin-test-mode',
          testMode ? '✓ Test mode · not saved' : 'Test mode (admin)',
          'toolbar-chip' + (testMode ? ' selected test-mode-chip' : ''),
          'aria-pressed="' + !!testMode + '" title="Play without saving: no statistics, streaks, achievements, cloud copy or leaderboard. Turning it off restores your real progress."',
        )
      : '';
  return `<div class="toolbar"><div class="segmented" role="group" aria-label="Game mode">${modes.map(([id, label, on]) => button(id, label, on ? 'selected' : '', 'aria-pressed="' + on + '"')).join('')}</div><span class="round-label">${extra}${testChip}<span>${info}</span></span></div>`;
}
// Every December the new AniLoop Wrapped is announced on the overview.
function wrappedBanner() {
  if (!currentUser || !wrappedSeason()) return '';
  return `<section class="wrapped-banner"><div><span class="mode-label">New</span><h2>Your AniLoop Wrapped ${wrappedUI.year()} is here.</h2><p>Your year in rounds, points, streaks and Duels.</p></div>${button('wrapped', 'Open Wrapped')}</section>`;
}
function hasProgress(s) {
  return Object.values(s?.games || {}).some((g) => g.scores?.length);
}
function nextButton(cls = 'btn') {
  if (social.active) return '';
  const s = session();
  if (state.mode === 'loop') {
    const id = selected || state.loopCategory;
    return view === 'game' && s.games[id].done ? button('loop-next', '⟳ Next loop round', cls) : '';
  }
  return state.mode === 'infinity'
    ? button(
        'next',
        'Next Infinity round',
        cls,
        canAdvance(s) ? '' : 'disabled title="Complete every category first."',
      ) +
        (!canAdvance(s) && hasProgress(s)
          ? button(
              'infinity-restart',
              '↻ Fresh round',
              cls.includes('small') ? 'btn ghost small' : 'btn ghost',
              'title="Throw this round away and start a new one. It will not count in your stats."',
            )
          : '')
    : button('home', 'Back to overview', cls);
}
function loopDashboard() {
  const practice = isMyList();
  const covers = (practice ? myList.entries : pack.anime).filter((a) => a.cover).slice(0, 8);
  const categories = LOOP_CATEGORIES.filter(({id}) => loopCategoryAvailable(id));
  return `${modeToolbar()}<section class="hero hub-hero loop-hero"><div class="hero-copy"><span class="hub-mode">Category loop</span><h1>One category.<br>Endless rounds.</h1><p>Pick a category and keep looping it: three new questions every round (one game for Anidle). Your Infinity and daily progress stay untouched.</p><div class="hero-actions">${button('play:' + state.loopCategory, state.loops?.[state.loopCategory] ? 'Continue ' + cat(state.loopCategory).name + ' loop' : 'Start ' + cat(state.loopCategory).name + ' loop')}${button('help', 'How to play', 'btn ghost')}</div></div><div class="hub-round-summary"><span>Loop rounds finished</span><strong>${fmt(LOOP_CATEGORIES.reduce((n, c) => n + loopStats(c.id).rounds, 0))}</strong><p>Each category keeps its own round counter, best score and average.</p></div></section><section class="hub-picker" aria-label="Choose a category to loop"><div class="category-grid loop-grid">${categories
    .map((c, index) => {
      const loop = (practice ? practiceSaves().loops : state.loops)?.[c.id],
        g = loop?.games[c.id],
        stats = loopStats(c.id);
      return `<button class="category-card hub-game-card" data-category="${c.id}" data-action="play:${c.id}">${covers[index] ? `<img class="hub-card-art" ${fastSrc(covers[index].cover, 640, esc)} alt="" loading="lazy" decoding="async">` : ''}<div class="card-top"><span class="category-icon">${catIcon(c.id)}</span><span class="badge">${loop ? 'Round ' + loop.number : c.rounds === 1 ? '1 game / round' : '3 questions / round'}</span></div><div class="hub-card-copy"><h3>${c.id === ZOOM.id ? t('zoom.loop') : localize(c.name) + ' loop'}</h3><p>${localize(c.description)}</p><div class="card-bottom"><span>${stats.rounds ? `Best ${fmt(stats.best)} · ${fmt(stats.rounds)} rounds` : 'Up to ' + fmt(c.max) + ' per round'}</span><strong>${g && (g.scores.length || g.guesses.length) ? 'Continue' : 'Loop'} <span aria-hidden="true">⟳</span></strong></div></div></button>`;
    })
    .join('')}</div></section>`;
}
function infinityGate() {
  if (!cloudInfinity.loading && !cloudInfinity.error)
    queueMicrotask(() =>
      cloudInfinity
        .load()
        .then(() => {
          if (remoteInfinity()) render();
        })
        .catch(onError),
    );
  return `${modeToolbar()}<section class="hero hub-hero"><div class="hero-copy"><h1>${cloudInfinity.error ? 'Infinity is unavailable.' : 'Loading Infinity…'}</h1>${cloudInfinity.error ? `<p>${esc(cloudInfinity.error)}</p>${button('infinity-retry', 'Try again')}` : ''}</div></section>`;
}
function dailyGate() {
  if (currentUser && accountChecked && !cloudDaily.loading && !cloudDaily.error)
    queueMicrotask(() =>
      cloudDaily
        .load()
        .then(() => {
          if (remoteDaily()) render();
        })
        .catch(onError),
    );
  const signedIn = !!currentUser,
    waiting = !accountChecked || (signedIn && (cloudDaily.loading || !cloudDaily.error));
  return `${modeToolbar()}<section class="hero hub-hero daily-gate"><div class="hero-copy"><span class="hub-mode">${t('daily')}</span><h1>${waiting ? t('daily.loading') : signedIn ? t('daily.unavailable') : t('daily.one.try')}</h1><p>${waiting ? t('daily.loading.questions') : signedIn ? esc(cloudDaily.error) : t('daily.gate.note')}</p><div class="hero-actions">${waiting ? '' : signedIn ? button('daily-retry', 'Try again') : button('login', 'Sign in to play') + button('register', 'Create account', 'btn ghost')}${button('mode-infinity', 'Play Infinity', 'btn ghost')}${button('mode-loop', 'Category loop', 'btn ghost')}</div></div></section>`;
}
/** True when every anime (and character) a session refers to exists in the given library. */
// Masked ranked questions (see maskedEntries) count as known once the server has sent their placeholder.
function knownEntry(index, id) {
  return maskedEntries.get(id) || index.get(id);
}
function sessionAnimeKnown(s, entries) {
  const index = animeLookup(entries);
  return (
    CATEGORIES.every((c) => s?.games?.[c.id]) &&
    sessionCategories(s).every((c) => {
      const g = s.games[c.id];
      if (!Array.isArray(g.questions)) return false;
      if (!g.questions.flat().every((id) => knownEntry(index, id))) return false;
      return (
        c.id !== 'character' ||
        (g.characterRefs || []).every((refs, r) =>
          refs.every((ref, i) => knownEntry(index, g.questions[r]?.[i])?.characters?.some((x) => x.id === ref)),
        )
      );
    })
  );
}
// ===== Archive: replay past daily quizzes as practice (no leaderboard, shards or streaks) =====
const validPastDay = (p) =>
  !!p &&
  /^\d{4}-\d{2}-\d{2}$/.test(p.day || '') &&
  p.session?.version === 2 &&
  sessionAnimeKnown(p.session, cloudMode ? starter.anime : pack.anime);
function prettyDay(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(getLanguage(), {month: 'short', day: 'numeric'});
}
const archiveToday = utcDay;
// Every day from AniLoop's first daily (ARCHIVE_START) up to yesterday, newest first.
function archiveDays() {
  const [y, m, d] = archiveToday().split('-').map(Number),
    days = [];
  for (let i = 1; ; i++) {
    const day = dayKey(new Date(y, m - 1, d - i));
    if (day < ARCHIVE_START) break;
    days.push(day);
  }
  return days;
}
function rememberPastDay() {
  const p = state.pastDay;
  if (!p || !hasProgress(p.session)) return;
  (state.archiveScores ??= {})[p.day] = {
    score: totalScore(p.session),
    done: completedCount(p.session),
    total: sessionCategories(p.session).length,
    ...(p.original === false ? {rebuilt: true} : {}),
  };
}
// Archive Dailies from 5 December 2026 have six categories; older saves don't record the total.
const archiveFinished = (r) => !!r && r.done === (r.total || CATEGORIES.length);
function archiveView() {
  rememberPastDay();
  const scores = state.archiveScores || {};
  return `${modeToolbar()}<section class="archive-heading"><span class="mode-label">${t('archive')}</span><h1>${t('archive.heading')}</h1><p>Every daily quiz since ${new Date(ARCHIVE_START + 'T12:00:00').toLocaleDateString(getLanguage(), {month: 'long', day: 'numeric', year: 'numeric'})}, with the same questions everyone got that day. Archive rounds are practice: they don't count for the leaderboard, Loop Shards or your daily streak.</p></section>${archiveDays().length ? '' : `<p class="archive-empty">No archived days yet. Today's daily quiz joins the archive tomorrow.</p>`}<div class="archive-grid">${archiveDays()
    .map((day) => {
      const r = scores[day],
        current = state.pastDay?.day === day,
        finished = archiveFinished(r),
        label = r ? (finished ? 'Replay' : 'Continue') : 'Play';
      return `<article class="archive-day ${finished ? 'is-done' : ''} ${current && state.mode === 'archive' ? 'is-current' : ''}"><div><strong>${esc(prettyDay(day))}</strong><small>${new Date(day + 'T12:00:00').toLocaleDateString(getLanguage(), {weekday: 'long'})}</small></div><p>${r ? `${fmt(r.score)} points · ${r.done}/${r.total || CATEGORIES.length} categories` : 'Not played yet'}${r?.rebuilt ? '<br><span class="archive-rebuilt">Rebuilt questions</span>' : ''}</p>${button('archive-play:' + day, label, finished ? 'btn ghost small' : 'btn small')}</article>`;
    })
    .join('')}</div>`;
}
async function playArchiveDay(day, {replay = false} = {}) {
  if (!archiveDays().includes(day)) throw new Error('This day is not in the archive.');
  rememberPastDay();
  let session,
    original = true;
  const done = archiveFinished(state.archiveScores?.[day]);
  if (state.pastDay?.day === day && !(done && replay)) ({session, original = true} = state.pastDay);
  else {
    const data = await communityAPI('/api/daily/archive?day=' + day);
    session = data.session || createSession('daily', day, `${day}:${starter.key}`, starter.anime, starter.key);
    original = data.original !== false;
  }
  // Own mode/seed so history and statistics keep archive rounds apart from real dailies.
  Object.assign(session, {mode: 'archive', seed: 'archive:' + day});
  state.pastDay = {day, session, original};
  state.mode = 'archive';
  persist();
  go('home');
}
function zoomHubCard() {
  if (!loopCategoryAvailable(ZOOM.id)) return '';
  return `<button class="category-card hub-game-card" data-category="zoom" data-action="play:zoom"><div class="card-top"><span class="category-icon">${catIcon(ZOOM.id)}</span></div><div class="hub-card-copy"><h3>${t('zoom.title')}</h3><p>${t('zoom.description')}</p><div class="card-bottom"><span>${t('zoom.loop.only')}</span><strong>${t('game.play')} <span aria-hidden="true">↗</span></strong></div></div></button>`;
}
function dashboard() {
  if (isLoop()) return loopDashboard();
  const s = session(),
    count = completedCount(s),
    categories = sessionCategories(s),
    first = categories.find((c) => !s.games[c.id].done),
    infinity = state.mode === 'infinity',
    covers = (isMyList() ? myList.entries : pack.anime).filter((a) => a.cover).slice(0, 8);
  return `${modeToolbar()}${count === categories.length ? `<div class="completion"><div><h2>${t('game.finish')}</h2><p>${fmt(totalScore(s))} of ${fmt(sessionMax(s))} points. ${infinity ? t('infinity.next.ready') : isArchive() ? 'Practice round from the archive · not on the leaderboard.' : 'A new daily quiz arrives tomorrow.'}</p>${dailyOverall(s)}</div><div class="completion-buttons">${scoreButton()}${infinity ? nextButton() : shareActions()}</div></div>` : ''}<section class="hero hub-hero"><div class="hero-copy"><span class="hub-mode">${infinity ? t('infinity.quiz') : t(remoteDaily() ? 'daily' : 'daily.practice')}</span><h1>${t('hub.head')}</h1><p>${t('hub.copy')}</p><div class="hero-actions">${first ? button(`play:${first.id}`, count ? 'Keep playing' : 'Start playing') : ''}${button('help', 'How to play', 'btn ghost')}</div></div><div class="hub-round-summary"><span>${infinity ? 'Your current loop' : 'Today’s progress'}</span><strong>${fmt(totalScore(s))}<small> / ${fmt(sessionMax(s))} points</small></strong><div class="progress-track" role="progressbar" aria-label="Completed categories" aria-valuemin="0" aria-valuemax="${categories.length}" aria-valuenow="${count}"><i style="width:${Math.round((count / categories.length) * 100)}%"></i></div><p>${count} of ${categories.length} categories complete</p>${infinity ? `<div class="summary-actions">${nextButton('btn secondary small')}</div>` : `<span class="subtle">${t('daily.reset')}</span>`}</div></section><section class="hub-picker" aria-label="Choose your challenge"><div class="category-grid">${categories
    .map((c, index) => {
      const g = s.games[c.id],
        started = g.scores.length || g.guesses.length || g.hints.length;
      return `<button class="category-card hub-game-card" data-category="${c.id}" data-action="play:${c.id}">${covers[index] ? `<img class="hub-card-art" ${fastSrc(covers[index].cover, 640, esc)} alt="" loading="lazy" decoding="async">` : ''}<div class="card-top"><span class="category-icon">${catIcon(c.id)}</span><span class="badge ${g.done ? 'done' : ''}">${g.done ? '✓ Complete' : started ? 'In progress' : c.id === 'anidle' ? '22 guesses' : '3 questions'}</span></div><div class="hub-card-copy"><h3>${localize(c.name)}</h3><p>${localize(c.description)}</p><div class="card-bottom"><span>${g.done ? fmt(g.scores.reduce((a, b) => a + b, 0)) : 'Up to ' + fmt(c.max)} points</span><strong>${g.done ? 'View result' : started ? 'Continue' : 'Play'} <span aria-hidden="true">↗</span></strong></div></div></button>`;
    })
    .join(
      '',
    )}${s.games.zoom ? '' : zoomHubCard()}<button type="button" class="hub-create-card" data-action="mode-loop"><span class="hub-create-symbol" aria-hidden="true">⟳</span><h3>Category loop</h3><p>Only screenshots? Only openings? Loop a single category with endless three-question rounds.</p><strong>Start looping <span aria-hidden="true">↗</span></strong></button></div></section>${wrappedBanner()}<section class="hub-community"><div><h2>Same anime. Your people.</h2><p>Compare your daily scores or take on the next loop together.</p></div><div>${button('friends', 'Friends', 'btn secondary')}${button('rooms', 'Party & Co-op', 'btn ghost')}</div></section>${social.dailyPanel()}${mediaNotice()}`;
}

function mediaNotice() {
  const entries = isMyList() ? myList.entries : pack.anime;
  const counts = catalogIndex(entries).counts;
  return `<aside class="notice"><span>◉</span><span><strong>${entries.length} anime in the pool</strong> · ${counts.screenshot.reduce((a, b) => a + b, 0)} scene sets · ${counts.character.reduce((a, b) => a + b, 0)} characters · ${counts.opening.reduce((a, b) => a + b, 0) + counts.ending.reduce((a, b) => a + b, 0)} music tracks. Easy, Medium, and Hard are reshuffled every round. ${button('library', 'Explore the pool', '')}</span></aside>`;
}
function field(name, label, list = 'anime', value = '') {
  return `<div class="field"><label for="${name}">${localize(label)}</label><input id="${name}" name="${name}" value="${esc(value)}" data-suggest="${list}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${name}-suggestions" autocomplete="off" placeholder="${t(list === 'character' ? 'game.name.placeholder' : 'game.title.placeholder')}"><div class="suggestions" id="${name}-suggestions" role="listbox" hidden></div></div>`;
}
function submitControls(extra = '') {
  return `<div class="form-actions"><span class="subtle">${extra || 'Choose a title from the suggestions.'}</span><div>${button('giveup', 'Give up', 'btn ghost small')} <button class="btn" type="submit">${t('game.answer.submit')}</button></div></div>`;
}
// The category the player just finished on this screen: keep showing the last question's result
// until they open the overview themselves. Anidle is a single game, so it goes straight to its result.
let lastGame = null,
  freshFinish = null;
function gameKey() {
  const s = session();
  return [state.mode, s.mode, s.number ?? '', s.day ?? '', selected].join(':');
}
function gameView() {
  const s = session();
  if (state.mode === 'infinity' && selected === ZOOM.id && !s.games.zoom) return dashboard();
  const c = cat(selected),
    g = s.games[selected],
    level = g.levels?.[g.index] || 'Mix',
    key = gameKey();
  if (lastGame?.key === key && !lastGame.done && g.done && selected !== 'anidle') freshFinish = key;
  else if (freshFinish !== key) freshFinish = null;
  lastGame = {key, done: g.done};
  const overview = g.done && freshFinish !== key;
  return `${modeToolbar()}<div class="game-heading" data-category="${c.id}"><div><span class="mode-label">${catIcon(c.id)} ${localize(c.name)}</span><h1>${overview ? t('game.result') : localize(c.verb)}</h1><p class="subtle round-meta">${c.id === 'anidle' ? `Guess ${g.attempt} / 22` : `${t('game.question', {current: g.index + 1, total: 3})}`} <span class="difficulty ${level.toLowerCase()}">${localize(level)}</span>${state.mode === 'infinity' ? `<span class="infinity-streak" aria-live="polite">${t(currentUser && !remoteInfinity() ? 'practice.streak' : 'infinity.streak')} <strong>${fmt(infinityCurrent())}</strong></span>` : ''}</p></div><div class="game-heading-actions">${isLoop() && !g.done ? button('loop-restart', '↻ New loop', 'btn ghost small', 'title="Throw this round away and start a new one. It will not count in your stats."') : ''}${state.mode === 'infinity' && !social.active && !canAdvance(session()) && hasProgress(session()) ? button('infinity-restart', '↻ Fresh round', 'btn ghost small', 'title="Throw this round away and start a new one. It will not count in your stats."') : ''}${button('help', '?', 'btn ghost small', 'aria-label="Show rules"')}</div></div><div class="game-layout"><section class="game-panel" data-category="${c.id}" aria-label="${esc(localize(c.name))}">${overview ? categorySummary(g) : `${selected === 'screenshot' ? screenshotView(g) : selected === ZOOM.id ? zoomView(g) : selected === 'character' ? characterView(g) : selected === 'anidle' ? anidleView(g) : musicView(g)}${g.scores.length > g.index ? resultView(g) : ''}`}</section></div>`;
}
const LOCK_ICON =
  '<svg class="hint-lock" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z"/></svg>';
/** Two-line hint button: the clue name and what pressing it does (cost, lock reason, state). */
function hintLabel(name, note, status = '') {
  return `<span class="hint-name">${status === 'used' ? '✓ ' : ''}${esc(name)}</span><small class="hint-note">${status === 'locked' ? LOCK_ICON : ''}${esc(note)}</small>`;
}
let zoomAnimation = null;
function beginZoomAnimation(game) {
  zoomAnimation = {seed: session().seed, index: game.index, from: zoomScale(game.hints.length)};
}
function zoomView(game) {
  const {seed} = session();
  const submitted = game.scores.length > game.index;
  const [x, y] = zoomPoint(seed, game.index);
  // Ranked Zoom images arrive already cut to the current level by the server, so CSS must not zoom again.
  const cropped = !!anime(game.questions[game.index])?.zoomCropped;
  const scale = cropped ? 1 : zoomScale(game.hints.length, submitted);
  const transition = cropped
    ? 1
    : zoomAnimation?.seed === seed && zoomAnimation.index === game.index
      ? zoomAnimation.from
      : scale;
  zoomAnimation = null;
  const src = questionFrames(game)[0];
  const hints = [1, 2, 3]
    .map((number) => {
      const used = game.hints.includes(number);
      const locked = !used && number !== game.hints.length + 1;
      const name = t('zoom.clue', {number});
      const note = t(used ? 'zoom.used' : locked ? 'zoom.locked' : 'zoom.cost', {count: fmt(2500)});
      return button(
        'hint:' + number,
        hintLabel(name, note, used ? 'used' : locked ? 'locked' : ''),
        'btn secondary small' + (used ? ' unlocked' : ''),
        submitted || used || locked ? 'disabled' : '',
      );
    })
    .join('');
  const form = submitted
    ? ''
    : `<form class="answer-form" data-form="anime"><div class="form-line">${field('answer', t('game.answer'))}<button type="submit" class="btn">${t('game.answer.check')}</button></div><div class="form-actions"><span class="subtle">${t('points.available', {count: fmt(roundScore(ZOOM.id, {correct: true, hints: game.hints.length}))})}</span>${button('giveup', 'Give up', 'btn ghost small')}</div></form>`;
  return `<div class="frame-wrap zoom-frame" style="--zoom-x:${x}%;--zoom-y:${y}%;--zoom-scale:${scale};--zoom-from:${transition}"><img class="question-image${transition !== scale ? ' is-zooming' : ''}" ${fastSrc(src, 1280, esc)} decoding="async" alt="${esc(t('zoom.scene'))}"></div><div class="hint-buttons">${hints}</div>${form}`;
}
function screenshotView(g) {
  const a = anime(g.questions[g.index]),
    submitted = g.scores.length > g.index,
    frames = questionFrames(g),
    index = g.activeFrame ?? 0,
    src = frames[Math.min(index, frames.length - 1)];
  return `<div class="frame-wrap"><img class="question-image" ${fastSrc(src, 1280, esc)} fetchpriority="high" decoding="async" alt="Mystery anime scene"><span class="frame-caption">${index === 0 ? 'Original scene' : 'Scene clue ' + index}</span></div><div class="hint-buttons">${button('view-frame:0', hintLabel('Original scene', index === 0 ? 'Showing' : 'View'), index === 0 ? 'unlocked' : '')}${[
    1, 2, 3,
  ]
    .map((n) => {
      const name = n === 3 ? 'Title clue' : `Scene clue ${n}`,
        used = g.hints.includes(n),
        locked = !used && n > 1 && !g.hints.includes(n - 1);
      const note = used
        ? n < 3
          ? 'View'
          : 'Shown below'
        : submitted
          ? 'Not used'
          : locked
            ? `After ${n === 3 ? 'scene clue 2' : 'clue ' + (n - 1)}`
            : 'Costs 2,500';
      return button(
        used && n < 3 ? `view-frame:${n}` : `hint:${n}`,
        hintLabel(name, note, used ? 'used' : locked && !submitted ? 'locked' : ''),
        [used ? 'unlocked' : '', locked && !submitted ? 'locked' : ''].join(' ').trim(),
        submitted || locked ? 'disabled' : '',
      );
    })
    .join(
      '',
    )}</div>${g.hints.includes(3) ? `<p class="hint-text hint-title">Main title: ${esc(maskTitle(a.englishTitle || a.alternativeTitle || a.title))}<br>Original title: ${esc(maskTitle(a.japaneseTitle || a.title))}</p>` : ''}${!submitted ? `<form class="answer-form" data-form="anime"><div class="form-line">${field('answer', 'Which anime is this?')}<button class="btn" type="submit">${t('game.answer.check')}</button></div><div class="form-actions"><span class="subtle">${fmt(roundScore('screenshot', {correct: true, hints: g.hints.length}))} points available</span>${button('giveup', 'Give up', 'btn ghost small')}</div></form>` : ''}`;
}
function characterView(g) {
  const submitted = g.scores.length > g.index,
    answers = g.answers[g.index]?.entries || [];
  return `<form data-form="characters">${submitted ? `<div class="round-score"><span>${t('game.score')}</span><strong>${fmt(g.scores[g.index])}</strong></div>` : ''}<div class="character-grid">${g.questions[
    g.index
  ]
    .map((id, i) => {
      const a = questionCharacter(g, i),
        r = answers[i];
      return `<article class="character-item"><img ${fastSrc(a.characterImage, 360, esc)} decoding="async" alt="Mystery character ${i + 1}">${submitted ? characterFeedback(a, r) : `${field('character-' + i, 'Character ' + (i + 1), 'character')}${field('anime-' + i, 'Anime')}`}</article>`;
    })
    .join(
      '',
    )}</div>${!submitted ? `<div class="answer-form">${submitControls('2,000 for the name · 500 for the anime')}</div>` : ''}</form>`;
}
function mediaElement(m, videoUnlocked, mode = 'audio', cover = null) {
  if (!m) return `<p class="media-error">${t('game.track.none')}</p>`;
  if (mode === 'video' && videoUnlocked && m.video)
    return `<div class="video-hint-layout ${selected === 'ending' ? 'with-cover' : ''}">${selected === 'ending' && cover ? `<figure class="ending-cover"><img id="${hintResource(cover, 'cover')}" alt="Blurred cover clue"><figcaption>Cover clue</figcaption></figure>` : ''}<div class="media-player"><div class="video-viewport" data-action="media-toggle" title="Click to play or pause"><video class="quiz-video" preload="metadata" playsinline data-start="zero" id="${hintResource(m.video, selected, selected === 'opening' ? m.videoWindow : undefined)}" aria-label="Blurred video clue"></video></div><p class="hint-processing" role="status">Preparing video… You can keep listening to the full audio.</p><div class="video-controls">${button('media-toggle', '▶', 'media-play', 'aria-label="Play video"')}<input id="video-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="Video position"><span id="video-time" class="media-time">0:00</span><label class="volume-label" for="video-volume" aria-label="Video volume">♪</label><input id="video-volume" type="range" min="0" max="1" step="0.01" value="${savedVolume()}" aria-label="Video volume">${button('media-fullscreen', '⛶', 'media-fullscreen', 'aria-label="Fullscreen video"')}</div>${selected === 'opening' ? '<p class="video-window-note" role="status">Loading video window…</p>' : ''}</div></div>`;
  return `<div class="music-stage full-audio" id="music-stage"><audio controls preload="metadata" controlslist="nodownload" src="${esc(m.audio || m.video)}" aria-label="Full music track"></audio></div>`;
}
function musicView(g) {
  const a = anime(g.questions[g.index]),
    submitted = g.scores.length > g.index,
    m = a[selected],
    hasHint = g.hints.length > 0,
    mode = g.musicMode || 'audio',
    protectedHintsAvailable = Boolean(m?.video);
  if (challengeUI.hardcore())
    return `${mediaElement(m, false)}${!submitted ? `<form class="answer-form" data-form="anime"><div class="form-line">${field('answer', 'Which anime is this track from?')}<button class="btn" type="submit">${t('game.answer.check')}</button></div><div class="form-actions">${button('giveup', 'Give up', 'btn ghost small')}</div></form>` : ''}`;
  if (!clientHints && m?.video && !submitted && !hasHint && mode === 'audio')
    requestHint({source: m.video, kind: selected, window: m.videoWindow}).catch(() => {});
  const controls = protectedHintsAvailable
    ? button(
        hasHint ? 'music-mode:video' : 'hint:1',
        hasHint
          ? hintLabel('Video clue', mode === 'video' ? 'Showing' : 'Watch', 'used')
          : hintLabel('Video clue', submitted ? 'Not used' : 'Costs 2,500'),
        mode === 'video' ? 'unlocked' : '',
        submitted && !hasHint ? 'disabled' : '',
      )
    : button('music-mode:audio', 'No video clue for this track', 'unlocked', 'disabled');
  return `${mediaElement(m, hasHint && protectedHintsAvailable, mode, a.cover)}<div class="hint-buttons music-mode-buttons">${button('music-mode:audio', hintLabel('Audio only', mode === 'audio' ? 'Playing' : 'Listen'), mode === 'audio' ? 'unlocked' : '')}${controls}</div>${!submitted ? `<form class="answer-form" data-form="anime"><div class="form-line">${field('answer', 'Which anime is this track from?')}<button class="btn" type="submit">${t('game.answer.check')}</button></div><div class="form-actions"><span class="subtle">${fmt(roundScore(selected, {correct: true, hints: g.hints.length}))} points available · complete audio track</span>${button('giveup', 'Give up', 'btn ghost small')}</div></form>` : ''}`;
}
const ANIDLE_MILESTONES = {13: 'Cover', 18: 'Synopsis', 22: 'Character'};
function anidleTrack(g) {
  const next = clueTarget(g.attempt),
    caption = g.done
      ? `Finished in ${g.guesses.length} ${g.guesses.length === 1 ? 'guess' : 'guesses'}`
      : g.attempt <= 3
        ? `Guess ${g.attempt} of 22 · the first three guesses are free`
        : next
          ? `Guess ${g.attempt} of 22 · next clue in ${next - g.attempt} ${next - g.attempt === 1 ? 'guess' : 'guesses'}`
          : `Guess ${g.attempt} of 22 · every clue is unlocked`;
  const cells = Array.from({length: 22}, (_, i) => {
    const n = i + 1,
      cls = [
        n < g.attempt ? 'is-used' : n === g.attempt && !g.done ? 'is-current' : '',
        n <= 3 ? 'is-free' : '',
        ANIDLE_MILESTONES[n] ? 'is-milestone' : '',
      ];
    return `<li class="${cls.join(' ').trim()}">${ANIDLE_MILESTONES[n] ? `<span>${ANIDLE_MILESTONES[n]}</span>` : ''}</li>`;
  }).join('');
  return `<div class="anidle-track"><ol aria-hidden="true">${cells}</ol><p>${caption}</p></div>`;
}
/** One rounded value pill; `state` is hit (match), near (close / narrowed), miss or unknown. */
function anidlePill(value, state, hint = '', said = '') {
  return `<span class="anidle-pill is-${state}">${value}${hint ? `<b aria-hidden="true">${hint}</b>` : ''}<span class="sr-only"> ${t('anidle.mark.' + state)}${said ? ' · ' + said : ''}</span></span>`;
}
function anidleCellLabel(key) {
  return `<span class="anidle-cell-label" aria-hidden="true">${t('anidle.column.' + key)}</span>`;
}
function anidleChipList(items) {
  if (!items.length) return '<span class="anidle-none">—</span>';
  // Every value is shown: matches first, then close, then the rest.
  const {visible, hidden} = groupAnidleTags(items, {locale: getLanguage()});
  return `<div class="anidle-chip-list">${[...visible, ...hidden]
    .map(
      ([text, state]) =>
        `<span class="anidle-pill small is-${state}">${esc(text)}<span class="sr-only"> ${t('anidle.mark.' + state)}</span></span>`,
    )
    .join('')}</div>`;
}
function anidleGuessRow(guess, target) {
  const a = anime(guess.id),
    r = compareAnime(a, target),
    arrow = (sign) => (sign > 0 ? '▲' : sign < 0 ? '▼' : ''),
    dir = (sign, up, down) => (sign > 0 ? `target is ${up}` : sign < 0 ? `target is ${down}` : 'exact match');
  return `<tr class="anidle-row ${sameSeries(a, target) ? 'is-correct' : ''}"><th scope="row"><span class="guess-no">#${guess.attempt}</span>${titleMarkup(a)}</th><td>${anidleCellLabel('year')}${anidlePill(a.year ?? '—', r.year === 0 ? 'hit' : 'miss', arrow(r.year), dir(r.year, 'later', 'earlier'))}</td><td>${anidleCellLabel('studio')}${anidlePill(esc(a.studio || '—'), r.studio ? 'hit' : 'miss')}</td><td>${anidleCellLabel('source')}${anidlePill(esc(a.source || '—'), r.source ? 'hit' : 'miss')}</td><td>${anidleCellLabel('rating')}${r.score === null ? anidlePill(a.score ?? '—', 'unknown') : anidlePill(a.score, r.score === 0 ? 'hit' : 'miss', arrow(r.score), dir(r.score, 'higher', 'lower'))}<small class="score-source">${esc(a.scoreSource || 'MyAnimeList')}</small></td><td>${anidleCellLabel('genres')}${anidleChipList(r.genres.map((t) => [t.value, t.match ? 'hit' : 'miss']))}</td><td>${anidleCellLabel('tags')}${anidleChipList(r.tags.map((t) => [t.value, t.match === 'primary' ? 'hit' : t.match === 'secondary' ? 'near' : 'miss']))}</td></tr>`;
}
function anidleView(g) {
  const hardcore = challengeUI.hardcore();
  const track = hardcore ? `<p class="subtle">Guess ${g.attempt} / 22</p>` : anidleTrack(g);
  const target = anime(g.questions[0]),
    done = g.done;
  const form = done
    ? ''
    : `<form class="answer-form anidle-form" data-form="anidle"><div class="form-line">${field('answer', 'Which anime is it?')}<button type="submit" class="btn">${t('game.guess.button')}</button></div><div class="form-actions">${!hardcore && g.attempt > 3 && clueTarget(g.attempt) ? button('skip-anidle', `Skip to ${g.attempt < 13 ? 'first' : g.attempt < 18 ? 'next' : 'last'} clue <small>guess ${clueTarget(g.attempt)}</small>`, 'btn secondary small') : '<span></span>'}${button('giveup', 'Give up', 'btn ghost small')}</div></form>`;
  if (!g.guesses.length)
    return `${track}${!hardcore && g.attempt >= 13 ? anidleClues(g, target) : ''}${form}<p class="anidle-empty">${t('anidle.intro')}</p>`;
  const head = ['anime', 'year', 'studio', 'source', 'rating', 'genres', 'tags']
    .map((key) => `<th scope="col">${t('anidle.column.' + key)}</th>`)
    .join('');
  return `${track}${!hardcore && g.attempt >= 13 ? anidleClues(g, target) : ''}${form}<div class="anidle-table-head"><div class="anidle-legend" aria-label="Colour key"><span><i class="is-hit"></i>${t('anidle.match')}</span><span><i class="is-near"></i>${t('anidle.close')}</span><span><i class="is-miss"></i>${t('anidle.no.match')}</span><span>▲ later · higher&nbsp;&nbsp;▼ earlier · lower</span></div><div class="summary-toggle"><button type="button" data-action="toggle-summary" role="switch" aria-checked="${state.showSummary !== false}" aria-controls="anidle-summary">${t('anidle.known')} <span class="switch ${state.showSummary !== false ? 'on' : ''}"></span></button></div></div><div class="anidle-table-wrap"><table class="anidle-table" role="table"><caption class="sr-only">Your guesses compared with the target anime</caption><thead><tr>${head}</tr></thead>${anidleSummaryView(g, target)}<tbody>${[
    ...g.guesses,
  ]
    .reverse()
    .map((guess) => anidleGuessRow(guess, target))
    .join('')}</tbody></table></div>`;
}
function nextCategory() {
  const s = session(),
    ids = sessionCategories(s).map((c) => c.id),
    at = ids.indexOf(selected);
  for (let k = 1; k < ids.length; k++) {
    const id = ids[(at + k) % ids.length];
    if (!s.games[id]?.done) return cat(id);
  }
  return null;
}
function nextCategoryButton(cls = 'btn') {
  const next = nextCategory();
  return next
    ? button('play:' + next.id, `Next: ${next.name} →`, cls)
    : button('home', state.mode === 'daily' ? 'See your daily result →' : 'See your round result →', cls);
}
function resultView(g) {
  const score = g.scores[g.index],
    a = selected === 'character' ? null : anime(g.questions[g.index]),
    answer = g.answers[g.index];
  return `<div class="result ${score === 0 ? 'wrong' : ''}" role="status"><strong>${t(score === 0 ? 'game.question.done' : 'game.good')}</strong><div class="result-score">${fmt(score)} points</div>${a ? `<p>The answer: <strong>${titleMarkup(a)}</strong></p>` : ''}${answer?.value ? `<p class="subtle">Your answer: ${esc(answer.value)}</p>` : ''}${questionDailyStats(selected, g.index, g.guesses.length)}${g.done ? `<p style="margin-top:8px">Category complete: ${fmt(g.scores.reduce((a, b) => a + b, 0))} / ${fmt(cat(selected).max)} points.</p><div class="result-actions">${button('show-overview', 'Overview')}${isLoop() ? button('loop-next', '⟳ Next loop round', 'btn ghost') : nextCategoryButton('btn ghost')}</div>` : button('continue', 'Next question')}</div>`;
}
function statsView() {
  return statistics.view();
}
function libraryTitle(a) {
  return titlePair(a)[0];
}
function libraryGenres() {
  if (libraryGenres.cache?.pack !== pack) {
    const m = new Map();
    for (const a of pack.anime) for (const g of a.genres || []) m.set(g, (m.get(g) || 0) + 1);
    libraryGenres.cache = {
      pack,
      list: [...m]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([g]) => g)
        .sort(),
    };
  }
  return libraryGenres.cache.list;
}
function libraryResults() {
  const list = catalogIndex(pack.anime)
    .search(libraryQuery, libraryCategory)
    .filter((a) => libraryGenre === 'all' || (a.genres || []).includes(libraryGenre));
  const key = (a) => libraryTitle(a).replace(/^[^\p{L}\p{N}]+/u, ''),
    byTitle = (a, b) => key(a).localeCompare(key(b), 'en', {sensitivity: 'base'});
  const by = {
    az: byTitle,
    score: (a, b) => (b.score || 0) - (a.score || 0) || byTitle(a, b),
    new: (a, b) => (b.year || 0) - (a.year || 0) || byTitle(a, b),
    old: (a, b) => (a.year || 9999) - (b.year || 9999) || byTitle(a, b),
  }[librarySort];
  return libraryQuery.trim() && librarySort === 'az' ? list : [...list].sort(by || byTitle);
}
function libraryCardMetadata(a) {
  return [
    a.screenshots?.length && t('pool.meta.scenes', {count: fmt(a.screenshots.length)}),
    a.characters?.length && t('pool.meta.characters', {count: fmt(a.characters.length)}),
    a.opening && t('categories.opening'),
    a.ending && t('categories.ending'),
  ]
    .filter(Boolean)
    .join(' · ');
}
function libraryCard(a) {
  const img = a.cover || a.characterImage || a.screenshots?.[0];
  return `<button type="button" class="pool-card" data-action="library-open:${esc(a.id)}"><span class="pool-cover">${img ? `<img loading="lazy" decoding="async" ${fastSrc(img, 300, esc)} alt="">` : '<span class="cover-placeholder">▧</span>'}${a.score ? `<span class="pool-score">★ ${Number(a.score).toFixed(1)}</span>` : ''}</span><span class="pool-card-copy"><strong>${esc(libraryTitle(a))}</strong><small>${[a.year, a.studio].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</small><span class="pool-card-meta">${esc(libraryCardMetadata(a))}</span></span></button>`;
}
function libraryDetailView(a) {
  if (!a) return '';
  const music = ['opening', 'ending']
    .map((k) =>
      a[k]
        ? `<div class="pool-track"><span class="mode-label">${k === 'opening' ? '♫ Opening' : '♪ Ending'}</span><strong>${esc(a[k].song || 'Untitled track')}</strong><small>${esc(a[k].artist || '')}</small>${a[k].audio || a[k].video ? `<audio controls preload="none" controlslist="nodownload" src="${esc(a[k].audio || a[k].video)}"></audio>` : ''}</div>`
        : '',
    )
    .join('');
  return `<div class="pool-detail-backdrop" data-action="library-close"></div><section class="pool-detail" role="dialog" aria-modal="true" aria-labelledby="pool-detail-title"><div class="pool-detail-hero">${a.cover ? `<img class="pool-detail-blur" ${fastSrc(a.cover, 300, esc)} alt="">` : ''}<div class="pool-detail-cover">${a.cover ? `<img ${fastSrc(a.cover, 300, esc)} alt="Cover">` : '<span class="cover-placeholder">▧</span>'}</div><div class="pool-detail-head"><span class="mode-label">${esc([a.year, a.source].filter(Boolean).join(' · '))}</span><h2 id="pool-detail-title">${titleMarkup(a)}</h2><p class="subtle">${esc(a.studio || 'Unknown studio')}${a.score ? ` · ★ ${Number(a.score).toFixed(2)}` : ''}</p><div class="pool-genres">${(a.genres || []).map((g) => `<span>${esc(g)}</span>`).join('')}</div></div>${button('library-close', '✕', 'pool-detail-close', 'aria-label="Close details"')}</div><div class="pool-detail-body">${a.hasSynopsis || a.synopsis ? `<p class="synopsis-clue library-synopsis" data-synopsis-id="${esc(a.id)}">${esc(synopsisText(a))}</p>` : ''}${a.screenshots?.length ? `<h3>Scenes</h3><div class="pool-scenes">${a.screenshots.map((src) => `<img loading="lazy" decoding="async" ${fastSrc(src, 480, esc)} alt="Scene from ${esc(libraryTitle(a))}">`).join('')}</div>` : ''}${
    a.characters?.length
      ? `<h3>Characters</h3><div class="pool-characters">${a.characters
          .slice(0, 12)
          .map(
            (c) =>
              `<figure>${c.image ? `<img loading="lazy" decoding="async" ${fastSrc(c.image, 160, esc)} alt="">` : '<span class="cover-placeholder">♙</span>'}<figcaption>${esc(localize(c.name))}</figcaption></figure>`,
          )
          .join('')}</div>`
      : ''
  }${music ? `<h3>Music</h3><div class="pool-music">${music}</div>` : ''}<div class="pool-detail-actions">${button('edit:' + a.id, 'Edit media', 'btn ghost small')}${button('library-close', 'Close', 'btn secondary small')}</div></div></section>`;
}
function libraryView() {
  const counts = catalogIndex(pack.anime).counts,
    filtered = libraryResults(),
    pages = Math.max(1, Math.ceil(filtered.length / LIBRARY_PAGE));
  libraryPage = Math.min(libraryPage, pages);
  const visible = filtered.slice((libraryPage - 1) * LIBRARY_PAGE, libraryPage * LIBRARY_PAGE),
    sum = (list) => list.reduce((a, b) => a + b, 0),
    filteredView = libraryQuery.trim() || libraryGenre !== 'all' || libraryCategory !== 'all';
  const pageButtons = [...new Set([1, libraryPage - 1, libraryPage, libraryPage + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  return `<section class="pool-heading"><div><span class="mode-label">Media pool</span><h1>${t('library.title')}</h1><p>Browse the scenes, characters and music behind your rounds. Heads-up: this page shows answers.</p></div><div class="pool-totals"><div><strong>${fmt(pack.anime.length)}</strong><span>anime</span></div><div><strong>${fmt(sum(counts.screenshot))}</strong><span>scene sets</span></div><div><strong>${fmt(sum(counts.character))}</strong><span>characters</span></div><div><strong>${fmt(sum(counts.opening) + sum(counts.ending))}</strong><span>tracks</span></div></div></section><div class="pool-toolbar"><div class="pool-search-field"><span aria-hidden="true">⌕</span><input id="library-search" type="search" value="${esc(libraryQuery)}" placeholder="Search a title, alias or character" autocomplete="off" aria-label="Search anime or characters"></div><label class="pool-select"><span>${t('pool.genre')}</span><select id="library-genre"><option value="all">${t('pool.genre.all')}</option>${libraryGenres()
    .map((g) => `<option value="${esc(g)}" ${libraryGenre === g ? 'selected' : ''}>${esc(g)}</option>`)
    .join(
      '',
    )}</select></label><label class="pool-select"><span>${t('pool.sort')}</span><select id="library-sort">${LIBRARY_SORTS.map(([id, label]) => `<option value="${id}" ${librarySort === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div><div class="pool-chips" role="group" aria-label="Category">${[['all', 'All', ''], ...CATEGORIES.map((c) => [c.id, c.name, catIcon(c.id)])].map(([id, label, icon]) => button('library-cat:' + id, `${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${label}`, 'pool-chip' + (libraryCategory === id ? ' selected' : ''), `aria-pressed="${libraryCategory === id}"`)).join('')}</div><p class="pool-results-count" id="pool-results">${fmt(filtered.length)} anime${pages > 1 ? ` · page ${libraryPage} of ${pages}` : ''}${filteredView ? ` · ${button('clear-library', 'Clear filters', 'link-button')}` : ''}</p><div class="pool-grid">${!visible.length ? `<div class="library-empty" role="status"><h3>${t('pool.no.results')}</h3><p>Try another title or character name, or loosen the filters.</p>${button('clear-library', 'Clear filters', 'btn ghost small')}</div>` : visible.map(libraryCard).join('')}</div>${pages > 1 ? `<nav class="library-pagination" aria-label="Pages">${button('library-page:' + String(libraryPage - 1), '‹', 'btn ghost small', 'aria-label="Previous page" ' + (libraryPage <= 1 ? 'disabled' : ''))}${pageButtons.map((n, i) => `${i && n - pageButtons[i - 1] > 1 ? '<span class="page-gap">…</span>' : ''}${button('library-page:' + n, String(n), 'btn ghost small page-number' + (n === libraryPage ? ' selected' : ''), n === libraryPage ? 'aria-current="page"' : '')}`).join('')}${button('library-page:' + String(libraryPage + 1), '›', 'btn ghost small', 'aria-label="Next page" ' + (libraryPage >= pages ? 'disabled' : ''))}</nav>` : ''}<details class="pool-manage"><summary>Manage media pack · <strong>${esc(pack.name)}</strong></summary><p class="subtle">Export the pool, import your own pack, or go back to the default collection.</p><div class="library-tools">${button('export-pack', 'Export pack', 'btn secondary small')}${button('import-pack', 'Import pack', 'btn ghost small')}${packKey() !== starter.key ? button('restore-pack', 'Restore default pool', 'btn ghost small') : ''}<input type="file" id="import-file" accept="application/json,.json" hidden></div></details>${libraryDetail ? libraryDetailView(anime(libraryDetail)) : ''}${editing ? editorView(anime(editing)) : ''}`;
}
function editorView(a) {
  return `<section class="panel editor" id="media-editor"><div class="section-top"><h2>${titleMarkup(a)}</h2>${button('close-editor', 'Close', 'btn ghost small')}</div><form data-form="editor"><div class="editor-body"><div class="field wide"><label for="screenshots">Screenshot URLs (one per line, up to three)</label><textarea name="screenshots" id="screenshots">${esc(
    a.screenshots
      .slice(0, 3)
      .filter((s) => !s.startsWith('data:'))
      .join('\n'),
  )}</textarea><p class="subtle">Or upload images. Empty fields keep the existing media.</p><input class="file-input" type="file" name="screenshot-files" accept="image/png,image/jpeg,image/webp,image/gif" multiple aria-label="Upload screenshots"></div><div class="field wide"><label for="characterImage">Character image URL</label><input id="characterImage" name="characterImage" type="text" value="${esc(a.characterImage?.startsWith('data:') ? '' : a.characterImage || '')}"><input class="file-input" type="file" name="character-file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="Upload character image"></div>${['opening', 'ending'].map((type) => `<div class="field"><h3 style="margin-bottom:14px">${type === 'opening' ? 'Opening' : 'Ending'}</h3><label for="${type}-audio">Audio URL</label><input id="${type}-audio" name="${type}-audio" value="${esc(a[type]?.audio?.startsWith('data:') ? '' : a[type]?.audio || '')}"><input class="file-input" type="file" name="${type}-audio-file" accept="audio/mpeg,audio/wav,audio/ogg,audio/webm" aria-label="${type}-Upload audio"><label for="${type}-video" style="margin-top:12px">Video URL (optional)</label><input id="${type}-video" name="${type}-video" value="${esc(a[type]?.video?.startsWith('data:') ? '' : a[type]?.video || '')}"><input class="file-input" type="file" name="${type}-video-file" accept="video/mp4,video/webm" aria-label="${type}-Upload video"><div style="margin-top:12px">${button(`preview:${a.id}:${type}`, a[type] ? '▶ Listen to clip' : 'No clip available', 'btn secondary small', a[type] ? '' : 'disabled')}</div></div>`).join('')}<div class="wide window-editor"><h4>Opening: allowed video window</h4><div class="window-fields"><div class="field"><label for="opening-start">Start (seconds)</label><input id="opening-start" name="opening-start" type="number" min="0" step="0.1" placeholder="Automatic: 35 %" value="${a.opening?.videoWindow?.startSeconds ?? ''}"></div><div class="field"><label for="opening-end">End (seconds)</label><input id="opening-end" name="opening-end" type="number" min="0" step="0.1" placeholder="Automatic: 65 %" value="${a.opening?.videoWindow?.endSeconds ?? ''}"></div></div><p>Leave both fields empty for 35–65% of the video. The video clue only plays inside this window. Audio remains complete.</p></div><p class="subtle wide">Hint videos should not reveal the anime title. Use media you have permission to use. Each upload is limited to 25 MB and stays on this device. </p><div class="wide"><button class="btn" type="submit">Save media & start new games</button></div></div></form></section>`;
}
function render() {
  if (selected === ZOOM.id && !loopCategoryAvailable(ZOOM.id)) selected = state.loopCategory = 'screenshot';
  if (isMyList() && !loopCategoryAvailable(selected || state.loopCategory)) {
    selected = null;
    state.loopCategory = myList.categories[0];
    if (view === 'game') selected = state.loopCategory;
  }
  const look = currentUser?.appearance;
  if (look && look !== adoptedLook) {
    adoptedLook = look;
    appearance.adoptRemote(look, true);
  } else if (cloudMode && currentUser && !look && adoptedLook !== currentUser.id) {
    adoptedLook = currentUser.id;
    appearance.pushLocal();
  }
  rememberAccount();
  appearance.updateContext();
  stopAudio();
  hintJobs = [];
  app.innerHTML = shell(
    remoteDaily() && !cloudDaily.session && ['home', 'game'].includes(view)
      ? dailyGate()
      : remoteInfinity() && !cloudInfinity.session && ['home', 'game'].includes(view)
        ? infinityGate()
        : view === 'home'
          ? dashboard()
          : view === 'game'
            ? gameView()
            : view === 'library'
              ? libraryView()
              : view === 'friends'
                ? friends.view()
                : view === 'appearance'
                  ? appearance.view()
                  : view === 'bug-report'
                    ? bugReport.view()
                    : POLICY_PAGES.includes(view)
                      ? policies.view(view)
                      : view === 'challenge'
                        ? challengeUI.view()
                        : view === 'wrapped'
                          ? wrappedUI.view()
                          : view === 'duel'
                            ? duelUI.view()
                            : social.isView(view)
                              ? social.view(view)
                              : view === 'leaderboard'
                                ? leaderboardView()
                                  : view === 'archive'
                                    ? archiveView()
                                    : view === 'account'
                                      ? accountView()
                                      : statsView(),
  );
  updateCountdown();
  prepareHints();
  centerActiveTabs();
  markLoadingImages();
  if (view === 'stats') statistics.afterRender();
  const heading = app.querySelector('main h1');
  if (heading) heading.setAttribute('tabindex', '-1');
  warmMedia();
  celebrateAnswer();
  measureHeader();
  applyVolume(app);
}
// Keep the fullscreen button's label in sync, however fullscreen was entered or left (button, Esc, F11).
function syncFullscreenButton() {
  const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
  for (const b of document.querySelectorAll('[data-action="media-fullscreen"]')) {
    b.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen video');
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Exit fullscreen' : 'Fullscreen';
  }
}
document.addEventListener('fullscreenchange', syncFullscreenButton);
document.addEventListener('webkitfullscreenchange', syncFullscreenButton);
// One remembered volume for opening/ending audio and video, kept in this browser.
const VOLUME_KEY = 'aniloop-volume';
function savedVolume() {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.7;
  } catch {
    return 0.7;
  }
}
function applyVolume(root = document) {
  const volume = savedVolume();
  for (const media of root.querySelectorAll('audio, video')) media.volume = volume;
}
// volumechange does not bubble, so listen in the capture phase for every player on the page.
document.addEventListener(
  'volumechange',
  (e) => {
    if (!(e.target instanceof HTMLMediaElement)) return;
    try {
      localStorage.setItem(VOLUME_KEY, String(Math.round(e.target.volume * 100) / 100));
    } catch {
      /* storage blocked: volume just isn't remembered */
    }
  },
  true,
);
// Pinned side panels (room party, game side panel, shop preview) need the sticky header's live height.
function measureHeader() {
  const header = app.querySelector('.sidebar'),
    pinned = header && ['sticky', 'fixed'].includes(getComputedStyle(header).position);
  document.documentElement.style.setProperty('--header-h', pinned ? header.offsetHeight + 'px' : '0px');
}
addEventListener('resize', measureHeader, {passive: true});
// On narrow screens the tab rows scroll sideways; keep the current tab visible.
function centerActiveTabs() {
  for (const bar of app.querySelectorAll('.sidebar-links, .sidebar nav[aria-label="categories"]')) {
    const active = bar.querySelector('.active');
    if (!active || bar.scrollWidth <= bar.clientWidth) continue;
    const a = active.getBoundingClientRect(),
      b = bar.getBoundingClientRect();
    bar.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }
}
// Question images show a shimmer until they arrive, so a slow connection never looks like a broken black box.
const LOADING_IMAGES = '.question-image, .character-item > img';
const loadingBox = (img) => img.closest('.frame-wrap') || img;
function markLoadingImages() {
  for (const img of app.querySelectorAll(LOADING_IMAGES))
    if (!img.complete || !img.naturalWidth) loadingBox(img).classList.add('media-loading');
}
app.addEventListener(
  'load',
  (e) => {
    if (e.target.matches?.(LOADING_IMAGES)) loadingBox(e.target).classList.remove('media-loading');
  },
  true,
);
let celebrateNext = false;
function celebrateAnswer() {
  if (!celebrateNext) return;
  const result = app.querySelector('.result');
  if (!result) return;
  celebrateNext = false;
  const effect = social.rewards?.slots?.effect;
  if (effect && !result.classList.contains('wrong')) celebrate(effect);
}
// Synopses are only needed for one Anidle clue, so they load in the background on demand.
let synopsisCache = null,
  synopsisRequest = null;
function loadSynopses() {
  return (synopsisRequest ??= fetch('data/synopsis.json')
    .then((r) => {
      if (!r.ok) throw new Error('synopsis');
      return r.json();
    })
    .then((data) => {
      synopsisCache = data;
      app.querySelectorAll('.synopsis-clue[data-synopsis-id]:not(.locked)').forEach((el) => {
        el.textContent = data[el.dataset.synopsisId] || 'No synopsis available.';
      });
    })
    .catch(() => {
      synopsisRequest = null;
    }));
}
function synopsisText(a) {
  if (typeof a.synopsis === 'string' && a.synopsis) return a.synopsis;
  if (synopsisCache) return synopsisCache[a.id] || 'No synopsis available.';
  loadSynopses();
  return 'Loading synopsis…';
}
// Preload the clues of the current question and the next question while the player thinks.
function warmMedia() {
  try {
    if (view === 'home') {
      const g = session()?.games?.screenshot;
      if (g?.questions?.[g.index] && !g.done) warmImages(questionFrames(g).slice(0, 1), 1280);
      return;
    }
    const g = view === 'game' && selected ? session()?.games?.[selected] : null;
    const music = (selected === 'opening' || selected === 'ending') && g?.questions?.[g.index] && !g.done
      ? anime(g.questions[g.index])?.[selected]
      : null;
    if (music?.video && g.scores.length <= g.index && !app.querySelector('.quiz-video'))
      warmVideo(music.video, music.videoWindow, selected === 'opening');
    else if (!app.querySelector('.quiz-video')) dropWarmVideo();
    if (!g?.questions?.length) return;
    if (selected === 'screenshot') {
      const urls = g.questions[g.index] ? questionFrames(g) : [];
      if (g.questions[g.index + 1]) urls.push(questionFrames(g, g.index + 1)[0]);
      warmImages(urls.filter(Boolean), 1280);
    } else if (selected === 'character' && g.questions[g.index + 1]) {
      warmImages(
        g.questions[g.index + 1].map((_, i) => questionCharacter(g, i, g.index + 1)?.characterImage).filter(Boolean),
        360,
      );
    } else if (selected === 'anidle' && !synopsisCache) loadSynopses();
  } catch {
    /* preloading is best effort */
  }
}
// Admin test mode: a throwaway copy of the progress; see persist() and the 'admin-test-mode' action.
let testMode = null;
let lastRouteURL = '',
  helpRoute = false;
function go(newView, {historyMode = 'push'} = {}) {
  helpRoute = newView === 'help';
  view = helpRoute ? 'home' : newView;
  const hash = routeHash({view: newView, selected, mode: state.mode, tab: appearance.tab()});
  if (historyMode !== 'none') {
    if (historyMode === 'replace') window.history.replaceState({aniloop: true, scroll: 0}, '', hash);
    else if (location.hash !== hash) {
      window.history.replaceState({...window.history.state, scroll: scrollY}, '', location.href);
      window.history.pushState({aniloop: true, aniloopPrevious: true, scroll: 0}, '', hash);
    }
  }
  lastRouteURL = location.href;
  render();
  window.scrollTo({top: 0, behavior: 'instant'});
  if (helpRoute) help();
  else app.querySelector('main h1')?.focus({preventScroll: true});
}
async function restoreNavigation() {
  if (!pack || lastRouteURL === location.href) return;
  const route = readRoute(location.hash, state.mode),
    restoreScroll = window.history.state?.scroll || 0;
  if (dialog.open) dialog.close();
  selected = route.selected;
  if (route.tab) appearance.setTab(route.tab);
  if (state.mode !== route.mode) {
    state.mode = route.mode;
    persist();
  }
  go(route.view, {historyMode: 'none'});
  window.scrollTo({top: restoreScroll, behavior: 'instant'});
  if (route.view === 'leaderboard') await loadLeaderboard();
  else if (route.view === 'duel') await duelUI.poll(true);
  else if (route.view === 'challenge') await challengeUI.load();
  else if (route.view === 'wrapped') await wrappedUI.load();
  else if (route.view === 'friends') await friends.load();
  else if (['rooms', 'room', 'rewards', 'appearance'].includes(route.view) && currentUser) {
    await social.refresh();
    if ((helpRoute ? 'help' : view) === route.view) render();
  }
}

function confirmDialog(title, body, action, label) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div><p>${body}</p><div class="form-actions">${button('close-dialog', 'Cancel', 'btn ghost')}${button(action, label)}</div>`;
  dialog.showModal();
}
// Support us: free ways to help a hobby project, plus the other Loops. Opens over the current page.
function supportDialog() {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">Support AniLoop</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div><div class="help-copy support-copy"><p>AniLoop is a personal project with no ads and no tracking. Thank you for playing!</p><h3>How you can help</h3><ul><li><strong>Buy us a coffee.</strong> A small tip on <a href="https://ko-fi.com/dailyloops" target="_blank" rel="noopener">Ko-fi</a> pays for the servers and the domain and keeps AniLoop free for everyone.</li><li><strong>Tell a friend.</strong> Share the Daily or challenge someone to a Duel; every new player keeps the leaderboards alive.</li><li><strong>Report what looks wrong.</strong> A wrong picture, a missing alias or a anime that should count: use “⚑ Wrong picture?” under a question or ${button('support-bug', 'Report a bug', 'link-button')}.</li><li><strong>Play together.</strong> Add friends, open their profiles and compare your Dailies.</li><li><strong>Try the other Loops.</strong> The same account works on <a href="https://ohemida.github.io/GameLoop/">GameLoop</a> and <a href="https://ohemida.github.io/ToonLoop/">ToonLoop</a>.</li></ul><div class="dialog-actions"><a class="btn" href="https://ko-fi.com/dailyloops" target="_blank" rel="noopener">☕ Support on Ko-fi</a>${button('support-share', 'Share AniLoop', 'btn ghost')}${button('close-dialog', 'Close', 'btn ghost')}</div></div>`;
  dialog.showModal();
}
function help() {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${t('help.title')}</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div><div class="help-copy"><p>${t('anidle.help.related')}</p><p>${t('zoom.help')}</p><p>${t('infinity.help.round')}</p><h3>Category loop</h3><p>Want only screenshots, or only openings? Switch to <strong>⟳ Category loop</strong> and pick a category. Every loop round has three questions (one game for Anidle); finish it and start the next round with one click. Each category keeps its own round counter, best score and average, separate from Infinity and the daily quiz.</p><h3>${t('infinity.help.scoring')}</h3><ul><li><strong>Screenshots:</strong> Three questions worth 10,000 points each. Every additional clue costs 2,500 points. Each question has three real scenes, selected randomly.</li><li><strong>Characters:</strong> Three questions with four characters each. Earn 2,000 points for each name and 500 for their anime. Partial answers count.</li><li><strong>Openings & Endings:</strong> Three questions per category, worth 5,000 points each. Hear the complete opening or ending. Unlock a blurred video clue for 2,500 points. Opening video is locked to 35–65% of the clip by default. Ending video is complete, allows free seeking, and includes a blurred cover.</li><li><strong>Anidle:</strong> Earn 10,000 points on guesses 1–3, then lose 500 per guess, including skips. You have 22 guesses, with 500 points available on the last. Cover clue at guess 13, synopsis at 18, most popular character at 22. The summary combines evidence from previous guesses.</li></ul><p>In Anidle, green means a match and amber a secondary tag. Arrows show whether the target year or rating is higher or lower. Ratings are saved catalog values; each guess shows its source. Missing values appear as —.</p><h3>Easy, Medium, Hard</h3><p>Each category except Anidle includes one Easy, Medium, and Hard question. Anime, characters, and scenes are randomly drawn from matching pools. Previous-round titles are avoided where possible. Anidle draws from anime with complete comparison data.</p><h3>Daily quiz & saves</h3><p>${cloudMode ? 'The daily quiz is the same for everyone, resets at midnight UTC and needs an account: you get one attempt, and the server checks every answer. Infinity and Category loops need no account and are saved in your browser; signed-in players also get a cloud copy.' : 'The Daily resets at midnight UTC. Sign in for one server-checked attempt a day, a leaderboard score and a Daily streak. Guests can play Daily practice, Infinity and Category loops on this device.'}</p></div>`;
  dialog.showModal();
}
function resolveTitle(value) {
  return ids().find((a) => matches(value, [a.title])) || ids().find((a) => matches(value, animeTitles(a)));
}
// A clue re-renders the question; keep what the player already typed (one title, or 8 character fields).
const typedAnswers = () =>
  [...app.querySelectorAll('form[data-form] input[name]')].map((input) => [input.name, input.value]);
function restoreAnswers(typed) {
  for (const [name, value] of typed) {
    const input = app.querySelector(`form[data-form] input[name="${name}"]`);
    if (input) input.value = value;
  }
  app.querySelector('#answer')?.focus();
}
function finish(score, answer) {
  const s = session(),
    g = s.games[selected];
  if (selected === 'screenshot') rememberScreenshots(g);
  if (selected === ZOOM.id) beginZoomAnimation(g);
  answer = {...answer, hints: [...g.hints], attempt: g.attempt};
  commitRound(s, selected, score, answer);
  recordInfinityAnswer(selected === 'character' ? answer.entries?.every((entry) => entry.character) : answer.correct);
  recordActivity(state, s);
  if (isLoop()) {
    if (g.done) {
      const total = g.scores.reduce((a, b) => a + b, 0),
        stats = loopStats(selected);
      stats.rounds++;
      stats.total += total;
      stats.best = Math.max(stats.best, total);
    }
  } else if (!isMyList()) captureRound(state, s, pack.name);
  if (currentUser && isArchive() && completedCount(s) === sessionCategories(s).length) {
    const owner = currentUser.id;
    communityAPI('/api/achievements/archive', {day: state.pastDay.day, round: s})
      .then(({unlocked}) => {
        if (currentUser?.id === owner) setAchievements(unlocked);
      })
      .catch(onError);
  }
  persist();
  render();
}
function giveup() {
  const g = session().games[selected];
  if (g.done || g.scores.length > g.index) return;
  finish(0, {
    value: 'Gave up',
    entries: selected === 'character' ? g.questions[g.index].map(() => ({character: false, anime: false})) : undefined,
  });
}
async function replacePack(newPack) {
  createSession('infinity', 1, 'validate', newPack?.anime || starter.anime, newPack?.key || starter.key);
  await savePack(newPack);
  archive(state.daily);
  archive(state.infinity);
  pack = newPack || starter;
  state.daily = null;
  state.infinity = null;
  editing = null;
  ensureSessions();
  persist();
  go('library');
  toast('Media pack activated. New rounds are ready.');
}
async function handleAction(action) {
  if (action.startsWith('auth-provider:')) {
    const provider = action.split(':')[1];
    if (!['local', 'supabase'].includes(provider) || (provider === 'supabase' && !supabaseEnabled)) return;
    const mode = dialog.querySelector('form')?.dataset.communityForm || 'login';
    authProvider = provider;
    authDialog(mode);
    return;
  }
  if (action === 'privacy-settings') {
    if (dialog.open) dialog.close();
    stopAudio();
    await privacyGate({force: true});
    return;
  }
  if (POLICY_PAGES.includes(action)) {
    if (dialog.open) dialog.close();
    go(action);
    return;
  }
  if (action === 'export-account') {
    const data = await communityAPI('/api/account/export');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'})),
      link = document.createElement('a');
    link.href = url;
    link.download = 'aniloop-account-data.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (bugReport.action(action)) return;
  if (action === 'support') {
    supportDialog();
    return;
  }
  if (action === 'support-bug') {
    dialog.close();
    await handleAction('bug-report');
    return;
  }
  if (action === 'support-share') {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) await navigator.share({title: document.title, url});
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copied. Thanks for sharing!');
      }
    } catch {
      /* the share sheet was closed */
    }
    return;
  }
  if (action === 'admin-test-mode') {
    if (!currentUser?.isAdmin) return;
    if (testMode) {
      // Back to the real progress exactly as it was before testing.
      state = testMode.backup;
      testMode = null;
      toast('Test mode off. Your real progress is back; nothing from the test was saved.');
    } else {
      persist();
      testMode = {backup: structuredClone(state)};
      toast('Test mode on: play freely. Nothing is saved or counted until you turn it off.');
    }
    selected = null;
    go('home');
    return;
  }
  if (action === 'theme-picker') {
    await appearance.action('appearance:tab:themes');
    await appearance.action('appearance');
    return;
  }
  if (await appearance.action(action)) return;
  if (statistics.action(action)) return;
  if (await friends.action(action)) return;
  if (action === 'duel') {
    go('duel');
    await duelUI.poll(true);
    return;
  }
  if (action === 'challenge') {
    go('challenge');
    await challengeUI.load();
    return;
  }
  if (action === 'wrapped') {
    go('wrapped');
    await wrappedUI.load();
    return;
  }
  if (await wrappedUI.action(action)) return;
  if (await challengeUI.action(action)) return;
  if (await duelUI.action(action)) return;
  if (await social.action(action)) return;
  if (action === 'login' || action === 'register' || action === 'forgot') {
    authDialog(action);
    return;
  }
  if (action === 'logout') {
    await reminders.clear().catch(() => {});
    if (cloudMode && currentUser) await communityAPI('/api/account/save', {state}).catch(() => {});
    await communityAPI('/api/logout', {});
    currentUser = null;
    if (cloudMode) {
      setStateScope(null);
      state = readState();
      ensureSessions();
    }
    social.clear();
    friends.clear();
    cloudDaily.clear();
    cloudInfinity.clear();
    duelUI.clear();
    challengeUI.clear();
    render();
    toast('Signed out.');
    return;
  }
  if (action === 'leaderboard') {
    selected = null;
    go('leaderboard');
    await loadLeaderboard();
    return;
  }
  if (action === 'board-refresh') {
    await loadLeaderboard();
    return;
  }
  if (action.startsWith('board-mode:')) {
    const mode = action.split(':')[1];
    board.mode =
      mode === 'challenges'
        ? challengeMode(board.lastChallenge)?.ranked
          ? board.lastChallenge
          : 'hardcore'
        : ['daily', 'duel'].includes(mode) || challengeMode(mode)?.ranked
          ? mode
          : 'infinity';
    await loadLeaderboard();
    return;
  }
  if (action.startsWith('board-duel-time:')) {
    const time = action.split(':')[1];
    board.duelTime = ['quick', 'bullet', 'long'].includes(time) ? time : 'quick';
    await loadLeaderboard();
    return;
  }
  if (action.startsWith('board-scope:')) {
    board.scope = action.split(':')[1] === 'friends' ? 'friends' : 'global';
    await loadLeaderboard();
    return;
  }
  if (action === 'my-list-clear') {
    await changeMyList('clear');
    return;
  }
  if (action === 'daily-reminder') {
    await reminders.toggle();
    return;
  }
  if (action === 'my-list-toggle') {
    if (!currentUser) {
      authDialog();
      return;
    }
    if (isMyList()) {
      state.useMyList = false;
    } else if (canUseMyList(state.mode)) {
      state.useMyList = true;
    } else if (myList.entries.length >= MIN_MY_LIST) {
      const missing = CATEGORIES.filter(({id}) => !myList.categories.includes(id)).map(({name}) => name);
      toast('This list needs more playable questions for ' + missing.join(', ') + '.');
      return;
    } else {
      go('account');
      document.querySelector('#my-list-settings')?.scrollIntoView();
      return;
    }
    persist();
    go('home');
    return;
  }
  if (action === 'submit-score') {
    if (isMyList()) return;
    await publishScore();
    return;
  }

  if (['home', 'library', 'stats', 'account'].includes(action)) {
    selected = null;
    go(action);
    return;
  }
  if (action === 'help') {
    // In a game the rules open right there, over the question; elsewhere the Help page opens.
    if (view === 'game') help();
    else go('help');
    return;
  }
  if (action.startsWith('library-page:')) {
    libraryPage = Math.max(1, Number(action.split(':')[1]));
    render();
    app.querySelector('#pool-results')?.scrollIntoView({block: 'start'});
    return;
  }
  if (action === 'toggle-summary') {
    state.showSummary = state.showSummary === false;
    persist();
    const summary = app.querySelector('#anidle-summary');
    if (summary) summary.hidden = !state.showSummary;
    const toggle = app.querySelector('[data-action=\"toggle-summary\"]');
    toggle?.setAttribute('aria-checked', String(state.showSummary));
    toggle?.querySelector('.switch')?.classList.toggle('on', state.showSummary);
    return;
  }
  if (action === 'anidle-symbols') {
    const enabled = document.documentElement.classList.toggle('anidle-symbols');
    try {
      localStorage.setItem(symbolsKey, enabled ? '1' : '0');
    } catch {}
    for (const toggle of app.querySelectorAll('[data-action="anidle-symbols"]'))
      toggle.setAttribute('aria-pressed', String(enabled));
    return;
  }
  if (action === 'daily-test' || action === 'daily-test-new') {
    if (!currentUser?.isAdmin) return;
    try {
      if (action === 'daily-test') testDaily = !testDaily;
      else await communityAPI('/api/admin/test-daily/new', {});
      cloudDaily.setMode(testDaily ? 'admin/test-daily' : 'daily');
      await cloudDaily.load();
      toast(testDaily ? 'Test Daily ready: random questions, not scored.' : 'Back to the real Daily.');
    } catch (error) {
      onError(error);
    }
    render();
    return;
  }
  if (action.startsWith('music-mode:')) {
    const g = session().games[selected],
      mode = action.split(':')[1];
    if (mode === 'video' && !g.hints.length) return;
    const answer = app.querySelector('#answer')?.value || '';
    g.musicMode = mode;
    persist();
    render();
    const field = app.querySelector('#answer');
    if (field) field.value = answer;
    return;
  }
  if (action === 'media-toggle') {
    // The video itself is clickable too; respect the play button's disabled state while the clue loads.
    if (app.querySelector('button[data-action="media-toggle"]')?.disabled) return;
    const video = app.querySelector('.quiz-video');
    if (video) {
      if (video.paused) await video.play();
      else video.pause();
    }
    return;
  }
  if (action === 'media-fullscreen') {
    // Toggle: the same button enters and leaves fullscreen.
    const current = document.fullscreenElement || document.webkitFullscreenElement;
    if (current) await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
    else {
      const player = app.querySelector('.media-player');
      await (player?.requestFullscreen?.() ?? player?.webkitRequestFullscreen?.());
    }
    return;
  }
  if (action === 'show-overview') {
    freshFinish = null;
    render();
    window.scrollTo({top: 0, behavior: 'smooth'});
    return;
  }
  if (action.startsWith('enlarge-scene:')) {
    const [r, i] = action.split(':').slice(1).map(Number),
      src = questionFrames(session().games.screenshot, r)[i];
    if (!src) return;
    dialog.classList.add('scene-dialog');
    dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">Question ${r + 1} · Scene ${i + 1}</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div><img class="scene-large" ${fastSrc(src, 1600, esc)} alt="Anime scene ${i + 1} of question ${r + 1}">`;
    dialog.querySelector('img').addEventListener('error', (e) => recoverImage(e.target), {once: true});
    dialog.showModal();
    return;
  }
  if (action === 'shortcuts') {
    shortcutHelp();
    return;
  }
  if (action === 'close-dialog') {
    dialog.close();
    stopAudio();
    if (helpRoute) {
      if (window.history.state?.aniloopPrevious) window.history.back();
      else go('home', {historyMode: 'replace'});
    }
    return;
  }
  if (action === 'infinity-retry') {
    await cloudInfinity.load();
    render();
    return;
  }
  if (action === 'daily-retry') {
    await setMode('daily');
    return;
  }
  if (action.startsWith('mode-')) {
    await setMode(action.slice(5));
    return;
  }
  if (action === 'archive') {
    go('archive');
    return;
  }
  if (action.startsWith('archive-play:')) {
    await playArchiveDay(action.slice(13), {replay: true});
    return;
  }
  const serverQuiz = remoteDaily() ? cloudDaily : remoteInfinity() ? cloudInfinity : null;
  if (serverQuiz?.session && view === 'game' && cat(selected) && (await quizAction(action, serverQuiz))) return;
  if (action.startsWith('play:')) {
    const id = action.slice(5);
    if (!cat(id) || !loopCategoryAvailable(id)) return;
    // Keep Zoom in the current round when it is available there.
    if (id === ZOOM.id && !session()?.games?.zoom) state.mode = 'loop';
    selected = id;
    if (state.mode === 'loop') {
      state.loopCategory = id;
      persist();
    }
    go('game');
    return;
  }
  if (action === 'loop-restart') {
    if (!isLoop()) return;
    const id = selected || state.loopCategory,
      old = loopSession(id);
    if (old.games[id].done) {
      await handleAction('loop-next');
      return;
    }
    if (!confirm('Start a new loop round? This round is thrown away and does not count in your loop statistics.'))
      return;
    const loops = isMyList() ? practiceSaves().loops : state.loops;
    loops[id] = createLoopSession(id, old.number, old);
    persist();
    render();
    window.scrollTo({top: 0, behavior: 'instant'});
    toast(`New ${cat(id).name} loop round. The old one was discarded.`);
    return;
  }
  if (action === 'infinity-restart') {
    const s = session();
    if (state.mode !== 'infinity' || social.active || canAdvance(s)) return;
    if (
      !confirm(
        'Start a fresh Infinity round? This round is thrown away and does not count in your statistics or on the leaderboard.',
      )
    )
      return;
    const key = s.key || `infinity:${s.seed}`;
    if (state.statistics?.rounds) state.statistics.rounds = state.statistics.rounds.filter((r) => r.key !== key);
    if (remoteInfinity()) {
      if (!(await cloudInfinity.act(null, 'restart'))) return;
    } else {
      recordInfinityAnswer(false);
      const next = newInfinity(s.number, ids(), s.packKey, s, isMyList());
      (isMyList() ? practiceSaves() : state).infinity = next;
    }
    persist();
    go('home');
    toast('Fresh Infinity round ready. The old one was discarded.');
    return;
  }
  if (action === 'loop-next') {
    if (!isLoop()) return;
    if (nextLoop()) {
      render();
      window.scrollTo({top: 0, behavior: 'instant'});
      app.querySelector('main h1')?.focus({preventScroll: true});
      toast(`${cat(selected || state.loopCategory).name} loop · round ${session().number}`);
    }
    return;
  }
  if (action === 'next') {
    if (!canAdvance(session())) {
      toast('Complete every category first.');
      return;
    }
    if (!isMyList()) archive(session());
    if (remoteInfinity()) {
      if (!(await cloudInfinity.act(null, 'next-round'))) return;
    } else if (isMyList()) {
      const previous = session();
      practiceSaves().infinity = newInfinity(previous.number + 1, ids(), myList.key, previous, true);
    } else {
      const previous = session();
      if (!canAdvance(previous)) throw new Error('Complete every category first.');
      state.infinity = newInfinity(previous.number + 1, ids(), previous.packKey, previous);
    }
    persist();
    go('home');
    toast(`Infinity-Round ${session().number} is ready.`);
    return;
  }
  if (action.startsWith('view-frame:')) {
    const g = session().games.screenshot,
      n = Number(action.split(':')[1]);
    if (n !== 0 && !g.hints.includes(n)) return;
    g.activeFrame = n;
    persist();
    render();
    return;
  }
  if (action === 'continue') {
    session().games[selected].activeFrame = 0;
    continueCategory(session(), selected);
    persist();
    render();
    return;
  }
  if (action.startsWith('hint:')) {
    const g = session().games[selected],
      n = Number(action.split(':')[1]);
    if (g.done || g.scores.length > g.index || g.hints.includes(n)) return;
    if ((selected === 'screenshot' || selected === ZOOM.id) && n > 1 && !g.hints.includes(n - 1)) return;
    if (selected === ZOOM.id) {
      if (n !== g.hints.length + 1 || n > 3) return;
      beginZoomAnimation(g);
    }
    const typed = typedAnswers();
    g.hints.push(n);
    if (selected === 'screenshot' && n < 3) g.activeFrame = n;
    if (selected === 'opening' || selected === 'ending') g.musicMode = 'video';
    persist();
    render();
    restoreAnswers(typed);
    return;
  }
  if (action === 'giveup') {
    giveup();
    return;
  }
  if (action === 'skip-anidle') {
    if (skipAnidle(session())) {
      recordInfinityAnswer(false);
      persist();
      render();
    }
    return;
  }
  if (action.startsWith('edit:')) {
    editing = action.slice(5);
    libraryDetail = null;
    render();
    document.querySelector('#media-editor')?.scrollIntoView({behavior: 'smooth'});
    return;
  }
  if (action === 'close-editor') {
    editing = null;
    render();
    return;
  }
  if (action.startsWith('preview:')) {
    const [, id, type] = action.split(':'),
      a = anime(id),
      m = a[type];
    if (!m) {
      toast('No clip is available for this anime.');
      return;
    }
    if (m.demo) {
      toast('Practice melodies are no longer supported.');
      return;
    }
    dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${titleMarkup(a)} · ${type}</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div>${m.video ? `<video controls class="music-video" src="${esc(m.video)}"></video>` : `<audio controls src="${esc(m.audio)}" style="width:100%"></audio>`}`;
    applyVolume(dialog);
    dialog.showModal();
    return;
  }
  if (action === 'share-image') {
    const blob = await renderShareImage(currentShare(), ownLook(), shownUser()?.username);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'AniLoop-result.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (action === 'share') {
    const result = currentShare();
    if (navigator.share) {
      try {
        await navigator.share({text: result.text, url: result.url});
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(result.copy);
      toast(t('share.copied'));
    } catch {
      dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${t('share')}</h2>${button('close-dialog', '×', '', 'aria-label="Close dialog"')}</div><div class="field"><textarea aria-label="Result to copy" readonly>${esc(result.copy)}</textarea></div><div class="hero-actions">${button('share-image', 'Download image', 'btn secondary small')}</div>`;
      dialog.showModal();
      dialog.querySelector('textarea').select();
    }
    return;
  }
  if (action === 'clear-library') {
    libraryQuery = '';
    libraryGenre = 'all';
    libraryCategory = 'all';
    libraryPage = 1;
    render();
    document.querySelector('#library-search')?.focus();
    return;
  }
  if (action.startsWith('library-cat:')) {
    const id = action.slice(12);
    libraryCategory = id === 'all' || cat(id) ? id : 'all';
    libraryPage = 1;
    render();
    return;
  }
  if (action.startsWith('library-open:')) {
    libraryDetail = action.slice(13);
    render();
    app.querySelector('.pool-detail-close')?.focus();
    if (anime(libraryDetail)?.hasSynopsis) loadSynopses();
    return;
  }
  if (action === 'library-close') {
    const id = libraryDetail;
    libraryDetail = null;
    render();
    app.querySelector(`[data-action="library-open:${CSS.escape(id || '')}"]`)?.focus();
    return;
  }
  if (action === 'export-pack') {
    const blob = new Blob([JSON.stringify(pack, null, 2)], {type: 'application/json'}),
      url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = 'aniloop-media-pack.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (action === 'import-pack') {
    document.querySelector('#import-file').click();
    return;
  }
  if (action === 'restore-pack') {
    confirmDialog(
      'Restore the default pool?',
      'Your current games will be archived. The default pool will replace your custom pack. Export it first if you want to keep it.',
      'confirm-restore',
      'Restore',
    );
    return;
  }
  if (action === 'confirm-restore') {
    dialog.close();
    await replacePack(null);
  }
}
async function fileData(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('Each file must be 25 MB or smaller.');
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Could not read the file.'));
    r.readAsDataURL(file);
  });
}
async function saveEditor(form) {
  const data = new FormData(form),
    newPack = structuredClone(pack),
    a = newPack.anime.find((a) => a.id === editing);
  const shots = String(data.get('screenshots'))
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (shots.length > 3) throw new Error('Use up to three screenshots.');
  if (shots.length) a.screenshots = shots;
  const uploads = data.getAll('screenshot-files').filter((f) => f.size);
  if (uploads.length > 3) throw new Error('Upload up to three screenshots.');
  if (uploads.length) a.screenshots = await Promise.all(uploads.map(fileData));
  const character = data.get('character-file');
  if (character?.size) {
    a.characterImage = await fileData(character);
    if (a.characters?.length) a.characters[0].image = a.characterImage;
  } else if (data.get('characterImage').trim()) a.characterImage = data.get('characterImage').trim();
  for (const type of ['opening', 'ending']) {
    let changed = false;
    const media = {...a[type]};
    for (const kind of ['audio', 'video']) {
      const file = data.get(`${type}-${kind}-file`),
        url = data.get(`${type}-${kind}`).trim();
      if (file?.size) {
        media[kind] = await fileData(file);
        changed = true;
      } else if (url) {
        media[kind] = url;
        changed = true;
      }
    }
    if (changed) {
      media.demo = false;
      media.difficulty ??= a.difficulty?.anidle || 'Medium';
      delete media.notes;
      a[type] = media;
    }
  }
  const startText = data.get('opening-start')?.trim() || '',
    endText = data.get('opening-end')?.trim() || '';
  if (a.opening) {
    if (startText || endText) {
      const start = Number(startText),
        end = Number(endText);
      if (!startText || !endText || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start)
        throw new Error('Enter a valid start and end in seconds.');
      if (a.opening.videoDuration && start >= a.opening.videoDuration)
        throw new Error('The time window starts after the video ends.');
      a.opening.videoWindow = {startSeconds: start, endSeconds: end};
    } else a.opening.videoWindow = {startFraction: 0.35, endFraction: 0.65};
  }
  newPack.key = uid();
  newPack.name = packKey() === starter.key ? 'My anime media pack' : pack.name;
  newPack.demo = newPack.anime.some((a) => a.opening?.demo || a.ending?.demo);
  validatePack(newPack);
  createSession('infinity', 1, 'validate', newPack.anime, newPack.key);
  await savePack(newPack);
  archive(state.daily);
  archive(state.infinity);
  pack = newPack;
  state.daily = null;
  state.infinity = null;
  ensureSessions();
  editing = a.id;
  render();
  document.querySelector('#media-editor')?.scrollIntoView();
  toast('Media saved. New game rounds are ready.');
}
async function submit(form) {
  const type = form.dataset.form,
    data = new FormData(form);
  if (challengeUI.active() && ['anime', 'characters', 'anidle'].includes(type)) {
    const mode = challengeUI.themedPack();
    if (mode) {
      const guesses =
        type === 'characters'
          ? [...data.entries()].filter(([name]) => name.startsWith('anime-')).map(([, value]) => value)
          : [data.get('answer')];
      const rejected = guesses.map((value) => rejectedPackTitle(value, mode)).find(Boolean);
      if (rejected) {
        toast(rejected.reason);
        return;
      }
    }
    await challengeUI.submit(form);
    return;
  }
  if (duelUI.active() && ['anime', 'characters', 'anidle'].includes(type)) {
    await duelUI.submit(form);
    return;
  }
  if (social.active && ['anime', 'characters', 'anidle'].includes(type)) {
    await social.answer(form);
    return;
  }
  if ((remoteDaily() || remoteInfinity()) && ['anime', 'characters', 'anidle'].includes(type)) {
    await quizAnswer(type, data, remoteDaily() ? cloudDaily : cloudInfinity);
    return;
  }
  if (type === 'editor') {
    await saveEditor(form);
    return;
  }
  const s = session(),
    g = s.games[selected];
  if (g.done || g.scores.length > g.index) return;
  if (type === 'anime') {
    const value = String(data.get('answer')).trim(),
      guess = resolveTitle(value);
    if (!guess) {
      toast('Choose an anime from the suggestions or give up.');
      return;
    }
    const target = anime(g.questions[g.index]);
    const correct = matches(value, animeTitles(target));
    finish(roundScore(selected, {correct, hints: g.hints.length}), {value: guess.title, correct});
    return;
  }
  if (type === 'characters') {
    let invalid = false;
    const entries = g.questions[g.index].map((id, i) => {
      const a = questionCharacter(g, i),
        cv = String(data.get(`character-${i}`)).trim(),
        av = String(data.get(`anime-${i}`)).trim();
      if (
        cv &&
        !pack.anime.some((x) =>
          matches(cv, [
            x.character,
            ...(x.characterAliases || []),
            ...(x.characters || []).flatMap((c) => [c.name, ...c.aliases]),
          ]),
        )
      )
        invalid = true;
      if (av && !resolveTitle(av)) invalid = true;
      return {
        character: matches(cv, [a.character, ...(a.characterAliases || [])]),
        anime: matches(av, animeTitles(a)),
        characterValue: cv,
        animeValue: av,
      };
    });
    if (invalid) {
      toast('Choose valid suggestions or leave unknown fields empty.');
      return;
    }
    finish(roundScore('character', {characters: entries}), {entries});
    return;
  }
  if (type === 'anidle') {
    const value = String(data.get('answer')).trim(),
      guess = resolveTitle(value);
    if (!guess) {
      toast('Choose an anime from the suggestions.');
      return;
    }
    if (g.guesses.some((x) => sameSeries(anime(x.id), guess))) {
      toast('You have already guessed this anime.');
      return;
    }
    recordActivity(state, s);
    g.guesses.push({id: guess.id, attempt: g.attempt});
    if (sameSeries(guess, anime(g.questions[0]))) {
      finish(roundScore('anidle', {correct: true, attempt: g.attempt}), {value: guess.title, correct: true});
      return;
    }
    if (g.attempt >= 22) {
      finish(0, {value: guess.title});
      return;
    }
    g.attempt++;
    recordInfinityAnswer(false);
    persist();
    render();
    document.querySelector('#answer')?.focus();
  }
}
async function setMode(mode) {
  state.mode = ['daily', 'loop'].includes(mode) || (mode === 'archive' && state.pastDay) ? mode : 'infinity';
  persist();
  if (remoteDaily() && currentUser && !cloudDaily.session) {
    const pending = cloudDaily.load();
    go('home');
    await pending;
    if (remoteDaily()) render();
    return;
  }
  go('home');
}
function afterQuizStep() {
  const completed = session().games[selected];
  if (selected === 'screenshot') {
    const game = session().games.screenshot;
    if (game.scores.length > game.index) {
      rememberScreenshots(game);
      persist();
    }
  }
  const s = session();
  recordActivity(state, s);
  if (s.games[selected]?.done) captureRound(state, s, pack.name);
  persist();
  render();
}
async function quizAction(action, quiz) {
  if (action.startsWith('hint:')) {
    const n = Number(action.split(':')[1]),
      typed = typedAnswers();
    if (!(await quiz.act(selected, 'hint', {number: n}))) return true;
    const g = session().games[selected];
    if (selected === 'screenshot' && n < 3) g.activeFrame = n;
    if (selected === 'opening' || selected === 'ending') g.musicMode = 'video';
    render();
    restoreAnswers(typed);
    return true;
  }
  if (action === 'giveup') {
    if (await quiz.act(selected, 'giveup')) afterQuizStep();
    return true;
  }
  if (action === 'skip-anidle') {
    if (await quiz.act(selected, 'skip')) render();
    return true;
  }
  if (action === 'continue') {
    if (await quiz.act(selected, 'continue')) render();
    return true;
  }
  return false;
}
async function quizAnswer(type, data, quiz) {
  if (type === 'characters') {
    if (
      await quiz.act(selected, 'answer', {
        entries: Array.from({length: 4}, (_, i) => ({
          characterValue: String(data.get('character-' + i) || '').trim(),
          animeValue: String(data.get('anime-' + i) || '').trim(),
        })),
      })
    )
      afterQuizStep();
    return;
  }
  const value = String(data.get('answer') || '').trim();
  if (!resolveTitle(value)) {
    toast(
      type === 'anidle' ? 'Choose an anime from the suggestions.' : 'Choose an anime from the suggestions or give up.',
    );
    return;
  }
  if (await quiz.act(selected, 'answer', {value})) afterQuizStep();
  if (type === 'anidle') document.querySelector('#answer')?.focus();
}
// A deploy or a short outage must not sign anyone out: keep the stored session and retry.
async function accountWithRetry() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await communityAPI('/api/account');
    } catch (error) {
      if (!cloudMode || !cloud.signedIn || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
    }
  }
}
function onError(error) {
  console.error(error);
  toast(error.message || 'The action could not be completed. Please try again.');
}
function updateCountdown() {
  const e = document.querySelector('#countdown');
  if (e) {
    const now = new Date(),
      midnight = new Date(now);
    midnight.setUTCHours(24, 0, 0, 0);
    const t = Math.max(0, Math.floor((midnight - now) / 1000));
    e.textContent = `Resets in ${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }
}
function closeSuggestions() {
  app.querySelectorAll('[data-suggest]').forEach((input) => {
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    const list = document.getElementById(input.getAttribute('aria-controls'));
    if (list) list.hidden = true;
  });
}
function showSuggestions(input) {
  const query = input.value.trim().toLocaleLowerCase('en'),
    list = document.getElementById(input.getAttribute('aria-controls'));
  if (!list) return;
  closeSuggestions();
  if (!query) return;
  const mode = challengeUI.themedPack();
  const covers = input.form?.dataset.form === 'anidle';
  // A title (or another season of it) that was already guessed is no longer offered.
  const guessed = covers ? session()?.games?.[selected]?.guesses || [] : [];
  const hide = guessed.length ? (r) => guessed.some((x) => sameSeries(anime(x.id), anime(r.id))) : null;
  const results = catalogIndex(mode ? challengeEntries(mode) : ids()).suggest(query, input.dataset.suggest, 7, hide);
  list.innerHTML = results.length
    ? results
        .map(
          (r, i) =>
            `<button type="button" role="option" tabindex="-1" aria-selected="false" id="${input.id}-option-${i}" data-value="${esc(r.title)}">${covers && r.cover ? `<img loading="lazy" decoding="async" width="32" height="32" ${fastSrc(r.cover, 64, esc)} alt="">` : ''}<span><strong>${esc(r.title)}</strong>${r.subtitle ? `<small>${esc(r.subtitle)}</small>` : ''}</span></button>`,
        )
        .join('')
    : '<p class="suggestions-empty">' + t('game.no.matches') + '</p>';
  if (mode) {
    const count = t('pack.suggestion.count', {count: fmt(challengeEntries(mode).length)});
    const invalid = input.dataset.suggest !== 'character' && rejectedPackTitle(query, mode);
    if (invalid) {
      const label = invalid.entry.englishTitle || invalid.entry.title;
      list.innerHTML =
        '<button type="button" role="option" tabindex="-1" aria-selected="false" aria-disabled="true" id="' +
        input.id +
        '-option-rejected" data-reason="' +
        esc(invalid.reason) +
        '"><strong>' +
        esc(label) +
        '</strong><small>' +
        esc(invalid.reason) +
        '</small></button>' +
        (results.length ? list.innerHTML : '');
    }
    list.insertAdjacentHTML('afterbegin', '<p class="suggestions-empty pack-suggestion-count">' + esc(count) + '</p>');
  }
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}
app.addEventListener('input', (event) => {
  if (event.target.matches('[data-suggest]')) showSuggestions(event.target);
});
app.addEventListener('focusin', (event) => {
  if (event.target.matches('[data-suggest]') && event.target.value) showSuggestions(event.target);
});
app.addEventListener('pointerdown', (event) => {
  const option = event.target.closest('.suggestions [role="option"]');
  if (option) {
    event.preventDefault();
    if (option.dataset.reason) {
      toast(option.dataset.reason);
      return;
    }
    const input = option.closest('.field').querySelector('input');
    input.value = option.dataset.value;
    social.fieldInput(input);
    closeSuggestions();
    input.focus();
  } else if (!event.target.closest('.field')) closeSuggestions();
});
app.addEventListener('focusout', (event) => {
  if (event.target.matches('[data-suggest]'))
    setTimeout(() => {
      if (!event.target.closest('.field')?.contains(document.activeElement)) closeSuggestions();
    }, 0);
});
app.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && libraryDetail && view === 'library') {
    event.preventDefault();
    handleAction('library-close').catch(onError);
    return;
  }
  const input = event.target;
  if (!input.matches('[data-suggest]')) return;
  const list = document.getElementById(input.getAttribute('aria-controls'));
  if (!list || list.hidden) return;
  const options = [...list.querySelectorAll('[role="option"]')];
  let index = options.findIndex((o) => o.getAttribute('aria-selected') === 'true');
  if (event.key === 'Escape') {
    closeSuggestions();
    event.preventDefault();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!options.length) return;
    index = (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options.forEach((o, i) => o.setAttribute('aria-selected', String(i === index)));
    input.setAttribute('aria-activedescendant', options[index].id);
    options[index].scrollIntoView({block: 'nearest'});
  }
  if (event.key === 'Enter' && index >= 0) {
    event.preventDefault();
    if (options[index].dataset.reason) {
      toast(options[index].dataset.reason);
      return;
    }
    input.value = options[index].dataset.value;
    social.fieldInput(input);
    closeSuggestions();
    if (input.id === 'answer') input.form?.requestSubmit();
  }
});
// Buttons that lead to a page behave like links: middle-click or Ctrl/⌘-click opens that page in a new tab.
const PAGE_ACTIONS = new Set([
  'home',
  'stats',
  'leaderboard',
  'friends',
  'rooms',
  'duel',
  'challenge',
  'wrapped',
  'rewards',
  'account',
  'library',
  'archive',
  'bug-report',
  'privacy',
  'cookies',
  'terms',
  'legal',
]);
function pageURL(action) {
  const [name, a, b] = String(action || '').split(':');
  let route = null;
  if (PAGE_ACTIONS.has(action)) route = {view: action};
  else if (name === 'play' && a) route = {view: 'game', selected: a};
  else if (name === 'appearance' && !a) route = {view: 'appearance', tab: appearance.tab()};
  else if (name === 'appearance' && a === 'tab' && b) route = {view: 'appearance', tab: b};
  return route ? location.pathname + location.search + routeHash({mode: state.mode, ...route}) : null;
}
function openInNewTab(e) {
  const b = e.target.closest('[data-action]'),
    url = b && !b.disabled && pageURL(b.dataset.action);
  if (!url) return false;
  e.preventDefault();
  window.open(url, '_blank', 'noopener');
  return true;
}
// Stop Windows' middle-click autoscroll on these buttons so the new-tab click goes through.
app.addEventListener('mousedown', (e) => {
  if (e.button === 1 && pageURL(e.target.closest('[data-action]')?.dataset.action)) e.preventDefault();
});
app.addEventListener('auxclick', (e) => {
  if (e.button === 1) openInNewTab(e);
});
app.addEventListener('click', (e) => {
  if ((e.ctrlKey || e.metaKey) && openInNewTab(e)) return;
  const b = e.target.closest('[data-action]');
  if (!b || b.disabled) return;
  e.preventDefault();
  handleAction(b.dataset.action).catch(onError);
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog && dialog.classList.contains('scene-dialog')) return dialog.close();
  const b = e.target.closest('[data-action]');
  if (b) handleAction(b.dataset.action).catch(onError);
});
dialog.addEventListener('close', () => {
  stopAudio();
  dialog.classList.remove('scene-dialog');
});
dialog.addEventListener('submit', (e) => {
  if (e.target.dataset.communityForm) {
    e.preventDefault();
    submitCommunity(e.target);
  }
});
app.addEventListener('submit', (e) => {
  if (e.target.matches('[data-duel-form]')) {
    e.preventDefault();
    duelUI.submit(e.target);
    return;
  }
  if (e.target.matches('[data-my-list-form]')) {
    e.preventDefault();
    changeMyList('import', String(new FormData(e.target).get('username') || '').trim());
    return;
  }
  e.preventDefault();
  if (e.target.hasAttribute('data-bug-report')) {
    bugReport.submit(e.target).catch(onError);
    return;
  }
  if (e.target.dataset.friendsForm) {
    friends.submit(e.target).catch(onError);
    return;
  }
  if (e.target.dataset.socialForm) {
    social.submit(e.target).catch(onError);
    return;
  }
  if (e.target.dataset.communityForm) {
    submitCommunity(e.target);
    return;
  }
  const form = e.target;
  const btn = form.querySelector('[type="submit"]');
  if (btn) btn.disabled = true;
  celebrateNext = ['anime', 'characters', 'anidle'].includes(form.dataset.form);
  submit(form)
    .catch(onError)
    .finally(() => {
      celebrateNext = false;
      if (btn?.isConnected) btn.disabled = false;
    });
});
app.addEventListener('input', (e) => {
  social.fieldInput(e.target);
  bugReport.input(e.target);
  appearance.input(e.target);
  if (e.target.id === 'library-search') {
    libraryQuery = e.target.value;
    libraryPage = 1;
    clearTimeout(libraryTimer);
    const cursor = e.target.selectionStart;
    libraryTimer = setTimeout(() => {
      render();
      const f = app.querySelector('#library-search');
      f?.focus();
      f?.setSelectionRange(cursor, cursor);
    }, 180);
    return;
  }
  if (e.target.matches?.('input[type="range"]')) fillRange(e.target);
  const video = app.querySelector('.quiz-video');
  if (!video) return;
  if (e.target.id === 'video-seek' && Number.isFinite(video.duration))
    video.currentTime =
      Number(video.dataset.windowStart || 0) +
      (Number(e.target.value) / 1000) *
        (Number(video.dataset.windowEnd || video.duration) - Number(video.dataset.windowStart || 0));
  if (e.target.id === 'video-volume') video.volume = Number(e.target.value);
});
app.addEventListener('change', async (e) => {
  if (e.target.id === 'display-language') {
    saveLanguage(e.target.value);
    render();
    document.getElementById('display-language')?.focus();
    return;
  }
  if (await appearance.change(e.target)) return;
  if (statistics.change(e.target)) return;
  if (e.target.id === 'friends-day') {
    await friends.selectDay(e.target.value);
    return;
  }
  if (e.target.id === 'board-challenge') {
    if (challengeMode(e.target.value)?.ranked) board.mode = board.lastChallenge = e.target.value;
    await loadLeaderboard();
    return;
  }
  if (e.target.id === 'board-period') {
    board.period = e.target.value;
    await loadLeaderboard();
    return;
  }
  if (e.target.id === 'library-genre') {
    libraryGenre = e.target.value;
    libraryPage = 1;
    render();
    return;
  }
  if (e.target.id === 'library-sort') {
    librarySort = LIBRARY_SORTS.some(([id]) => id === e.target.value) ? e.target.value : 'az';
    libraryPage = 1;
    render();
    return;
  }
  if (e.target.id === 'import-file' && e.target.files[0])
    try {
      const file = e.target.files[0];
      if (file.size > 150 * 1024 * 1024) throw new Error('The pack is too large (150 MB maximum).');
      const imported = validatePack(JSON.parse(await file.text()));
      if (imported.demo || imported.anime.some((a) => a.opening?.demo || a.ending?.demo))
        throw new Error('Use a pack with real media.');
      createSession('infinity', 1, 'validate', imported.anime, imported.key);
      imported.key = uid();
      window.pendingPack = imported;
      confirmDialog(
        'Activate media pack?',
        `“${esc(imported.name)}” contains ${imported.anime.length} anime. Activating it replaces your current pack and starts new games. Export your current pack first to keep it.`,
        'confirm-import',
        'Activate',
      );
    } catch (error) {
      onError(error);
    }
});
dialog.addEventListener('click', async (e) => {
  if (e.target.closest('[data-action="confirm-import"]') && window.pendingPack) {
    dialog.close();
    const imported = window.pendingPack;
    delete window.pendingPack;
    try {
      await replacePack(imported);
    } catch (error) {
      onError(error);
    }
  }
});
app.addEventListener(
  'error',
  (e) => {
    if (e.target.matches('img')) {
      if (recoverImage(e.target) || retryMediaImage(e.target)) return;
      if (e.target.dataset.failed) return;
      e.target.dataset.failed = '1';
      if (e.target.matches(LOADING_IMAGES)) loadingBox(e.target).classList.remove('media-loading');
      e.target.alt = 'Image unavailable. Check its source in the media library.';
      e.target.style.minHeight = '100px';
    } else if (e.target.matches('audio,video') && !e.target.classList.contains('hint-source')) {
      const m = e.target;
      if (m.dataset.failed) return;
      m.dataset.failed = '1';
      const note = document.createElement('p');
      note.className = 'media-error';
      note.textContent = 'This clip is unavailable or unsupported. Check its library source or try again.';
      const retry = document.createElement('button');
      retry.className = 'btn ghost small';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => {
        m.dataset.failed = '';
        note.remove();
        m.load();
      });
      note.append(' ', retry);
      m.after(note);
    }
  },
  true,
);
async function init() {
  appearance.restore();
  if (cloudMode && cloud?.signedIn && accountCache?.rewards) social.setRewards(accountCache.rewards);
  // The pool is ~800 KB compressed; show a branded loading screen instead of a blank page meanwhile.
  if (!app.firstElementChild)
    app.innerHTML =
      '<div class="boot-loading" role="status"><img src="assets/mark.svg" alt="" width="56" height="56"><strong>AniLoop</strong><span>Loading the anime library…</span><span class="boot-bar" aria-hidden="true"></span></div>';
  try {
    const response = await fetch('data/pool-lite.json');
    if (!response.ok) throw new Error('Could not load the anime pool.');
    starter = validatePack(unpackLite(await response.json()));
    let custom;
    try {
      custom = await loadPack();
      if (custom) validatePack(custom);
    } catch {
      toast('Custom media could not be loaded. Using the default pool.');
    }
    pack = custom && !custom.demo ? custom : starter;
    ensureSessions();
    const initialRoute = readRoute(location.hash, state.mode);
    if (state.mode !== initialRoute.mode) {
      state.mode = initialRoute.mode;
      persist();
    }
    selected = initialRoute.selected;
    if (initialRoute.tab) appearance.setTab(initialRoute.tab);
    go(initialRoute.view, {historyMode: 'replace'});
    try {
      const [account, config] = await Promise.all([
        accountWithRetry(),
        cloudMode
          ? communityAPI('/api/config').catch(() => ({supabaseEnabled: true}))
          : communityAPI('/api/config').catch(() => ({supabaseEnabled: false})),
      ]);
      const previousUser = currentUser;
      currentUser = account.user;
      supabaseEnabled = cloudMode || config.supabaseEnabled === true;
      if (cloudMode) await switchStateForUser(currentUser, previousUser);
      if (!dialog.open)
        authProvider = cloudMode
          ? 'supabase'
          : currentUser
            ? currentUser.provider || 'local'
            : supabaseEnabled
              ? 'supabase'
              : 'local';
    } catch {
      currentUser = null;
      if (cloudMode && cloud.signedIn)
        toast('The server is not reachable right now. You are still signed in, reload in a moment.');
    }
    accountChecked = true;
    await Promise.all([
      social.refresh(),
      refreshStreaks(),
      refreshAchievements(),
      refreshMyList(),
      reminders.refresh(),
    ]);
    if (remoteDaily()) render();
    if (view === 'leaderboard') await loadLeaderboard();
    else if (view === 'challenge') await challengeUI.load();
    else if (view === 'wrapped') await wrappedUI.load();
    else if (view === 'friends') await friends.load();
    // Redraw every page once the account is known, so the header shows the signed-in player everywhere.
    else render();
    if (initialRoute.view === 'home') social.boot();
    setInterval(() => {
      updateCountdown();
      social.tick();
      duelUI.tick();
      challengeUI.tick();
      if (currentUser && streakCheckedDay !== utcDay()) {
        refreshStreaks().then((updated) => {
          if (!updated) return;
          const previous = app.querySelector('.header-daily-streak');
          if (previous) previous.outerHTML = headerStreak();
          if (view === 'stats') render();
        });
      }
      if (state.daily.seed !== `${utcDay()}:${packKey()}`) {
        ensureSessions();
        if (!remoteDaily() && state.mode === 'daily' && !social.active) {
          go('home');
          toast('A new daily quiz has begun.');
        }
      }
      if (cloudDaily.day && cloudDaily.day !== new Date().toISOString().slice(0, 10) && !cloudDaily.loading) {
        cloudDaily.clear();
        if (remoteDaily()) {
          toast('A new daily quiz has begun.');
          setMode('daily').catch(onError);
        }
      }
    }, 1000);
  } catch (error) {
    app.innerHTML = `<main class="page"><div class="panel"><h1>AniLoop could not start.</h1><p style="margin-top:20px">${esc(error.message)} ${cloudMode ? 'Check the Supabase project configuration and deployed Edge Function.' : 'Start the project with python3 server.py and open localhost:8097.'}</p></div></main>`;
  }
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !currentUser || !(await refreshStreaks())) return;
  const previous = app.querySelector('.header-daily-streak');
  if (previous) previous.outerHTML = headerStreak();
  if (view === 'stats' || view === 'account') render();
});
window.addEventListener('popstate', () => restoreNavigation().catch(onError));
window.addEventListener('hashchange', () => restoreNavigation().catch(onError));
dialog.addEventListener('cancel', (event) => {
  if (helpRoute) {
    event.preventDefault();
    handleAction('close-dialog').catch(onError);
  }
});
const policies = createPolicies({button});
const bugReport = createBugReport({esc, button, api: communityAPI, go, render, getView: () => view});
const appearance = createAppearance({
  esc,
  fmt,
  button,
  app,
  avatarUrl: ownProfileUrl,
  setUserPatch: (patch) => {
    if (currentUser) Object.assign(currentUser, patch);
  },
  getView: () => view,
  user: () => shownUser(),
  rewards: () => social.rewards,
  setRewards: (value) => social.setRewards(value),
  freezeCount: () => dailyStreak()?.freeze?.owned ?? null,
  freezeExpires: () => dailyStreak()?.freeze?.expires || [],
  refreshStreaks,
  refreshRewards: () => social.refresh(),
  api: communityAPI,
  go,
  render,
  toast,
  login: () => authDialog(),
});
const statistics = createStatistics({
  esc,
  fmt,
  button,
  app,
  state: () => state,
  session: () =>
    state.mode === 'daily'
      ? remoteDaily()
        ? cloudDaily.session
        : state.daily
      : remoteInfinity()
        ? cloudInfinity.session
        : state.infinity,
  dailyStreak,
  infinityBest,
  achievementsView,
  wrappedButton: () =>
    currentUser && wrappedUI.year() ? button('wrapped', 'Wrapped ' + wrappedUI.year(), 'btn secondary small') : '',
  render,
  play: (mode) => {
    setMode(mode).catch(onError);
  },
});
const friends = createFriends({
  avatarUrl: () => (cloudMode ? ownProfileUrl() : null),
  esc,
  button,
  fmt,
  api: communityAPI,
  user: () => currentUser,
  getView: () => view,
  go,
  render,
  toast,
  login: () => authDialog(),
  playDaily: () => {
    setMode('daily').catch(onError);
  },
});
const social = createSocial({
  playable: (s) => sessionAnimeKnown(s, starter.anime),
  appearanceTeaser: () => appearance.rewardsTeaser(),
  checkAchievements: () => refreshAchievements(true),
  avatarUrl: () => (cloudMode ? ownProfileUrl() : null),
  titleMarkup,
  app,
  dialog,
  esc,
  button,
  fmt,
  api: communityAPI,
  user: () => currentUser,
  getView: () => view,
  select: (value) => {
    selected = value;
  },
  go,
  render,
  toast,
  login: () => authDialog(),
  playDaily: () => {
    setMode('daily').catch(onError);
  },
  anime,
  views: {
    screenshot: screenshotView,
    character: characterView,
    opening: musicView,
    ending: musicView,
    anidle: anidleView,
  },
});
// Admins can switch the Daily screen to an unscored test run with random questions.
let testDaily = false;
const cloudDaily = createCloudDaily({
  refreshStreaks,
  onUnlock: setAchievements,
  api: communityAPI,
  user: () => currentUser,
  playable: (s) => sessionAnimeKnown(s, starter.anime),
  toast,
  setRewards: (value) => {
    social.setRewards(value);
  },
});
const cloudInfinity = createCloudDaily(
  {
    onUnlock: setAchievements,
    onStreak: (infinity) => {
      if (streaks && streaks.owner === currentUser?.id) streaks.infinity = infinity;
    },
    api: communityAPI,
    user: () => currentUser,
    playable: (s) => sessionAnimeKnown(s, starter.anime),
  },
  'infinity',
);
const onlineQuestion = {
  api: communityAPI,
  esc,
  button,
  fmt,
  render,
  view: () => view,
  user: () => currentUser,
  select: (category) => {
    selected = category;
  },
  category: cat,
  playable: (game, category) =>
    game.questions.flat().every((id) => knownEntry(animeLookup(starter.anime), id)) &&
    (category !== 'character' ||
      game.characterRefs[0].every((ref, i) =>
        knownEntry(animeLookup(starter.anime), game.questions[0][i])?.characters?.some(
          (character) => character.id === ref,
        ),
      )),
  question: (game, category) =>
    ({screenshot: screenshotView, character: characterView, opening: musicView, ending: musicView, anidle: anidleView})[
      category
    ](game),
  // Correct answer, the player's answer and points of a finished single-question game (end-of-run overviews).
  answerCell: (game, category) => {
    const score = game.scores?.[0] || 0,
      answer = game.answers?.[0] || {};
    const mark = (ok, text) => `<span class="${ok ? 'ov-ok' : 'ov-miss'}">${ok ? '✓' : '✗'} ${text}</span>`;
    if (category === 'character') {
      // One line per character, in the same order in every column: name and anime are graded separately.
      const entries = answer.entries || [];
      const correct = game.questions[0].map((id, i) => {
        const a = anime(id);
        const name = a?.characters?.find((c) => c.id === game.characterRefs[0][i])?.name || '?';
        return `<li><strong>${esc(name)}</strong><small>${a ? esc(libraryTitle(a)) : '?'}</small></li>`;
      });
      const given = game.questions[0].map((_, i) => {
        const e = entries[i] || {};
        return `<li>${mark(e.character, esc(e.characterValue || 'no name'))}${mark(e.anime, esc(e.animeValue || 'no anime'))}</li>`;
      });
      const names = entries.filter((e) => e.character).length,
        titles = entries.filter((e) => e.anime).length;
      return {
        score,
        correct: `<strong class="ov-spacer" aria-hidden="true">&nbsp;</strong><span class="ov-note">Character · anime</span><ol class="ov-characters">${correct.join('')}</ol>`,
        given: `<span class="ov-note">${names}/4 names · ${titles}/4 anime</span><ol class="ov-characters">${given.join('')}</ol>`,
      };
    }
    const target = anime(game.questions[0]);
    const given =
      category === 'anidle'
        ? score
          ? `Solved in ${game.attempt} ${game.attempt === 1 ? 'guess' : 'guesses'}`
          : 'Not solved'
        : answer.value
          ? esc(answer.value)
          : '—';
    return {score, correct: target ? titleMarkup(target) : '—', given: mark(score > 0, given)};
  },
  // Score and answer of a finished single-question game (Packs, Hardcore), with the caller's next button.
  result: (game, category, actions = '') => {
    const score = game.scores[0] || 0,
      a = category === 'character' ? null : anime(game.questions[0]),
      answer = game.answers?.[0];
    return `<div class="result ${score === 0 ? 'wrong' : ''}" role="status"><strong>${t(score === 0 ? 'game.question.done' : 'game.good')}</strong><div class="result-score">${fmt(score)} points</div>${a ? `<p>The answer: <strong>${titleMarkup(a)}</strong></p>` : ''}${answer?.value ? `<p class="subtle">Your answer: ${esc(answer.value)}</p>` : ''}<div class="result-actions">${actions}</div></div>`;
  },
  leaderboard: async (mode = 'duel', duelTime = null) => {
    board.mode = mode;
    if (duelTime) board.duelTime = duelTime;
    if (challengeMode(mode)) board.lastChallenge = mode;
    go('leaderboard');
    await loadLeaderboard();
  },
};
const duelUI = createDuelUI(onlineQuestion);
const challengeUI = createChallengeUI(onlineQuestion);
const wrappedUI = createWrappedUI({
  api: communityAPI,
  esc,
  button,
  fmt,
  render,
  toast,
  view: () => view,
  user: () => currentUser,
  isAdmin: () => !!currentUser?.isAdmin,
  dailyBest: () => (streaks?.owner === currentUser?.id ? streaks?.daily?.best : 0) || 0,
  infinityBest: () => infinityBest(),
  achievements: () => (achievementAccount === currentUser?.id ? Object.keys(unlockedAchievements).length : 0),
});
const reminders = createReminderSettings({
  user: () => currentUser,
  api: communityAPI,
  button,
  esc,
  render,
  inSettings: () => view === 'account',
});
attachShortcuts({app, dialog, handle: (action) => handleAction(action).catch(onError)});
installServiceWorker();
init();
if (recoveryReturn) authDialog('reset');
else if (recoveryError) {
  authDialog('forgot');
  const message = dialog.querySelector('.account-error');
  message.hidden = false;
  message.textContent = recoveryError;
}
