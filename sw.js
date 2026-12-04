/* Cache AniLoop’s versioned app shell and static assets. */
importScripts('./precache.js');

const base = new URL(self.registration.scope);
const cachePrefix = 'aniloop-shell:' + base.pathname + ':';
const cacheName = cachePrefix + self.ANILOOP_SHELL.version;
const files = new Map(
  self.ANILOOP_SHELL.files.map((file) => {
    const url = new URL(file, base);
    return [url.href, url.href];
  }),
);
const fallback = new Map(
  [...files.keys()].map((file) => {
    const url = new URL(file);
    url.search = '';
    return [url.href, file];
  }),
);
const index = new URL('index.html', base).href;

self.addEventListener('install', (event) => {
  // Take over right away: otherwise an old worker keeps serving the old pool until every AniLoop tab is closed.
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll([...files.keys()].map((file) => new Request(file, {cache: 'reload'}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  if (request.mode === 'navigate' && (url.pathname === base.pathname || url.pathname === new URL(index).pathname)) {
    event.respondWith(
      fetch(request).catch(async () => (await (await caches.open(cacheName)).match(index)) || Response.error()),
    );
    return;
  }
  const asset = files.get(url.href) || (!url.search && fallback.get(url.href));
  if (asset)
    event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(asset)) || fetch(request)));
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {}
  const body = typeof payload.body === 'string' ? payload.body.slice(0, 100) : 'Today’s Daily is ready.';
  event.waitUntil(
    self.registration.showNotification('AniLoop', {
      body,
      icon: new URL('assets/icon-192.png', base).href,
      tag: 'aniloop-daily',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const next = new URL('./#home?mode=daily', base).href;
  event.waitUntil(
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(async (windows) => {
      const current = windows.find(
        (client) =>
          client.url.startsWith(base.href) &&
          [base.pathname, new URL(index).pathname].includes(new URL(client.url).pathname),
      );
      if (current) {
        await current.navigate(next);
        return current.focus();
      }
      return self.clients.openWindow(next);
    }),
  );
});
