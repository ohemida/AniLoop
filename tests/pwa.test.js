import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {shellManifest} from '../scripts/stamp_assets.mjs';
import {pushBody, pushEndpoint, Reminders} from '../cloud/reminders.js';

test('precache exactly matches the current static shell and excludes APIs and provider media', async () => {
  const script = await readFile(new URL('../precache.js', import.meta.url), 'utf8');
  const shell = JSON.parse(script.match(/self\.ANILOOP_SHELL = (.+);/)[1]);
  assert.deepEqual(shell, await shellManifest());
  assert.ok(shell.files.includes('manifest.webmanifest'));
  assert.ok(shell.files.some((path) => /^app\.js\?v=[0-9a-f]{10}$/.test(path)));
  assert.ok(shell.files.every((path) => !/^(?:https?:|\/|api\/)|\/media\//.test(path)));
});

test('push endpoints are vendor HTTPS URLs, and completed Dailies are skipped', async () => {
  assert.equal(
    pushEndpoint('https://fcm.googleapis.com/fcm/send/testing'),
    'https://fcm.googleapis.com/fcm/send/testing',
  );
  for (const endpoint of [
    'https://localhost/send',
    'http://fcm.googleapis.com/test',
    'https://fcm.googleapis.com.evil.net/test',
  ])
    assert.equal(pushEndpoint(endpoint), null);
  assert.equal(pushBody({completedToday: true}), null);
  assert.equal(pushBody({atRisk: true, current: 12}), 'Your 12-day streak is at risk.');
  assert.equal(pushBody({atRisk: false}), 'Today’s Daily is ready.');
  let patch;
  const repo = {
    request: async () => [{id: 'device', user_id: 'owner', lease_until: '2026-12-03T00:30:00Z', subscription: {}}],
    transaction: () => ({get: async () => null, commit: async () => true}),
    dailyDates: async (_, today) => [today],
    mutate: async (...args) => {
      patch = args;
    },
  };
  const reminders = new Reminders(repo, {publicKey: 'key', sender: () => assert.fail('already completed')});
  assert.deepEqual(await reminders.deliver(), {sent: 0, failed: 0});
  assert.equal(patch[0], 'PATCH');
});

test('worker serves the offline shell under /AniLoop/ and shows a push without open clients', async () => {
  const callbacks = {};
  const scope = 'https://example.test/AniLoop/';
  const cache = {
    match: async (url) => new Response(url),
    addAll: async (requests) => {
      assert.ok(requests.every(({url}) => url.startsWith(scope)));
    },
  };
  let push;
  const self = {
    ANILOOP_SHELL: {version: 'test', files: ['index.html', 'app.js?v=123']},
    registration: {
      scope,
      showNotification: async (...args) => {
        push = args;
      },
    },
    addEventListener: (name, callback) => {
      callbacks[name] = callback;
    },
    skipWaiting: async () => {
      skipped = true;
    },
  };
  let skipped = false;
  const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  runInNewContext(source, {
    self,
    importScripts() {},
    URL,
    Request,
    Response,
    caches: {open: async () => cache},
    fetch: async () => {
      throw new Error('offline');
    },
  });
  let response;
  callbacks.install({
    waitUntil: (promise) => {
      response = promise;
    },
  });
  await response;
  assert.equal(skipped, true, 'a new worker takes over without waiting for tabs to close');
  callbacks.fetch({
    request: {method: 'GET', mode: 'navigate', url: scope, headers: new Headers()},
    respondWith: (promise) => {
      response = promise;
    },
  });
  assert.equal(await (await response).text(), scope + 'index.html');
  response = undefined;
  callbacks.fetch({
    request: new Request(scope + 'api/account'),
    respondWith: (promise) => {
      response = promise;
    },
  });
  assert.equal(response, undefined);
  callbacks.push({
    data: {json: () => ({body: 'Today’s Daily is ready.'})},
    waitUntil: (promise) => {
      response = promise;
    },
  });
  await response;
  assert.equal(push[1].body, 'Today’s Daily is ready.');
});
