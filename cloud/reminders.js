import {check, today} from './engine.js';
import {adjustedDailyStreak} from './streaks.js';
import {transaction} from './store.js';

const hosts =
  /^(?:fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+push\.apple\.com|(?:[a-z0-9-]+\.)+(?:notify|wns)\.windows\.com)$/i;

export function pushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      url.pathname !== '/' &&
      hosts.test(url.hostname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function pushBody(daily) {
  if (daily.completedToday) return null;
  return daily.atRisk ? 'Your ' + daily.current + '-day streak is at risk.' : 'Today’s Daily is ready.';
}
async function endpointId(endpoint) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export class Reminders {
  constructor(repo, {publicKey = '', sender = null} = {}) {
    this.repo = repo;
    this.publicKey = sender ? publicKey : '';
    this.sender = sender;
  }
  async change(actor, data) {
    const endpoint = pushEndpoint(data.subscription?.endpoint || data.endpoint);
    check(endpoint, 'This browser’s notification provider is unavailable.');
    const id = await endpointId(endpoint);
    if (data.action === 'remove') {
      await this.repo.mutate(
        'DELETE',
        '/rest/v1/aniloop_reminders?' +
          new URLSearchParams({
            id: 'eq.' + id,
            user_id: 'eq.' + actor,
          }),
      );
    } else {
      check(data.action === 'subscribe' && this.publicKey, 'Daily reminders are unavailable.');
      const {p256dh, auth} = data.subscription?.keys || {};
      check(
        typeof p256dh === 'string' &&
          /^[A-Za-z0-9_-]{87}=?$/.test(p256dh) &&
          typeof auth === 'string' &&
          /^[A-Za-z0-9_-]{22}={0,2}$/.test(auth),
        'The browser subscription is invalid.',
      );
      await this.repo.request('/rest/v1/rpc/aniloop_set_reminder', {
        p_user: actor,
        p_id: id,
        p_subscription: {endpoint, keys: {p256dh, auth}},
      });
    }
    return {ok: true};
  }
  async deliver() {
    check(this.publicKey, 'Daily reminders are unavailable.', 503);
    const day = today();
    const rows = await this.repo.request('/rest/v1/rpc/aniloop_claim_reminders', {p_day: day});
    let sent = 0;
    let failed = 0;
    const settle = async (row) => {
      const rowPath =
        '/rest/v1/aniloop_reminders?' +
        new URLSearchParams({
          id: 'eq.' + row.id,
          user_id: 'eq.' + row.user_id,
          lease_until: 'eq.' + row.lease_until,
        });
      try {
        const daily = await transaction(this.repo, row.user_id, (tx) =>
          adjustedDailyStreak(this.repo, tx, row.user_id, day),
        );
        const body = pushBody(daily);
        const status = body ? await this.sender(row.subscription, body) : 204;
        if ([404, 410].includes(status)) await this.repo.mutate('DELETE', rowPath);
        else if (status >= 200 && status < 300) {
          await this.repo.mutate('PATCH', rowPath, {sent_day: day, lease_until: null});
          if (body) sent++;
        } else failed++;
      } catch {
        failed++;
      }
    };
    for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map(settle));
    return {sent, failed};
  }
}
