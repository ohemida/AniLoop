import {t, localize} from './i18n.js';
let installation = null;
export function installServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return Promise.resolve(null);
  return (installation ??= navigator.serviceWorker.register('./sw.js', {updateViaCache: 'none'}).catch(() => null));
}
function browserSupported() {
  return 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator && window.isSecureContext;
}
function decodeKey(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0));
}

export function createReminderSettings(ctx) {
  const marker = 'aniloop-reminder-account';
  let publicKey = '';
  let enabled = false;
  let busy = false;
  let message = '';
  const ownership = () => {
    try {
      return localStorage.getItem(marker);
    } catch {
      return null;
    }
  };
  const remember = (id) => {
    try {
      if (id) localStorage.setItem(marker, id);
      else localStorage.removeItem(marker);
    } catch {}
  };

  async function refresh() {
    if (!ctx.user() || !browserSupported()) return;
    const owner = String(ctx.user().id);
    try {
      const [{publicKey: key}, registration] = await Promise.all([ctx.api('/api/reminders'), installServiceWorker()]);
      if (String(ctx.user()?.id) !== owner) return;
      publicKey = key || '';
      const device = await registration?.pushManager.getSubscription();
      enabled = Boolean(device && ownership() === owner && Notification.permission === 'granted');
    } catch {}
  }

  async function clear() {
    if (!enabled && !ownership()) return;
    try {
      const registration = await installServiceWorker();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription && ownership() === String(ctx.user()?.id)) {
        await ctx.api('/api/reminders', {action: 'remove', endpoint: subscription.endpoint}).catch(() => {});
        await subscription.unsubscribe();
      }
    } finally {
      enabled = false;
      remember(null);
    }
  }

  async function toggle() {
    if (busy || !ctx.user() || !browserSupported() || !publicKey) return;
    busy = true;
    message = '';
    try {
      if (enabled) {
        await clear();
        message = 'Daily reminder turned off on this device.';
      } else {
        const owner = String(ctx.user().id);
        const permission =
          Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
        if (permission !== 'granted') throw new Error('Notifications are blocked on this device.');
        const registration = await installServiceWorker();
        if (!registration?.active) throw new Error('Reload AniLoop to finish installing notifications.');
        let subscription = await registration.pushManager.getSubscription();
        subscription ??= await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(publicKey),
        });
        if (String(ctx.user()?.id) !== owner) {
          await subscription.unsubscribe();
          return;
        }
        try {
          await ctx.api('/api/reminders', {action: 'subscribe', subscription: subscription.toJSON()});
        } catch (error) {
          await subscription.unsubscribe().catch(() => {});
          throw error;
        }
        if (String(ctx.user()?.id) !== owner) {
          await subscription.unsubscribe();
          return;
        }
        remember(owner);
        enabled = true;
        message = 'Daily reminder turned on for this device.';
      }
    } catch (error) {
      message = error.message || 'Notifications are unavailable on this device.';
    } finally {
      busy = false;
      if (ctx.inSettings()) ctx.render();
    }
  }

  function view() {
    const supported = browserSupported();
    // Hide the whole setting until the server has push keys and the browser can use them.
    if (!enabled && (!supported || !publicKey)) return '';
    const status =
      message ||
      (!supported
        ? 'This browser does not support background reminders.'
        : !publicKey
          ? 'Reminders are unavailable on this server.'
          : '');
    return `<section class="panel account-settings"><h2>${t('reminder')}</h2><p class="subtle">${t('reminder.description')}</p>${ctx.button(
      'daily-reminder',
      enabled ? 'Daily reminder on' : 'Daily reminder off',
      'btn secondary small',
      'role="switch" aria-label="Daily reminder" aria-checked="' +
        enabled +
        '"' +
        (!supported || !publicKey || busy ? ' disabled' : ''),
    )}<p class="subtle" role="status">${ctx.esc(localize(status))}</p></section>`;
  }
  return {refresh, clear, toggle, view};
}
