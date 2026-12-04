"""Opt-in browser notifications delivered by the local server while it is running."""
from hashlib import sha256
import json
import logging
import os
import re
import threading
import time
from urllib.parse import urlsplit

from community import APIError

HOSTS = re.compile(r'(?:fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|'
                   r'(?:[a-z0-9-]+\.)+push\.apple\.com|(?:[a-z0-9-]+\.)+(?:notify|wns)\.windows\.com)', re.I)


def endpoint_for(value):
    if not isinstance(value, str) or len(value) > 2048 or any(ord(char) < 33 for char in value):
        return None
    try:
        url = urlsplit(value)
        if url.scheme == 'https' and url.hostname and HOSTS.fullmatch(url.hostname) and (
            url.port in (None, 443) and not url.username and not url.password and not url.fragment and url.path not in ('', '/')
        ):
            return value
    except ValueError:
        pass
    return None


def push_body(daily):
    if daily['completedToday']:
        return None
    if daily['atRisk']:
        return f"Your {daily['current']}-day streak is at risk."
    return 'Today’s Daily is ready.'


class Reminders:
    def __init__(self, daily, sender=None, public_key=None):
        self.daily = daily
        self.community = daily.community
        self.private_key = os.environ.get('ANILOOP_VAPID_PRIVATE_KEY', '')
        self.public_key = public_key or (os.environ.get('ANILOOP_VAPID_PUBLIC_KEY', '') if self.private_key else '')
        self.sender = sender or self.send
        self.stopped = threading.Event()
        self.thread = None
        with self.community.db() as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS reminders(
                id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                subscription TEXT NOT NULL, sent_day TEXT, lease_until INTEGER
            );
            CREATE INDEX IF NOT EXISTS reminder_owner ON reminders(user_id);''')

    def change(self, user, data):
        subscription = data.get('subscription') or {}
        if not isinstance(subscription, dict):
            raise APIError('The browser subscription is invalid.')
        endpoint = endpoint_for(subscription.get('endpoint') or data.get('endpoint'))
        if not endpoint:
            raise APIError('This browser’s notification provider is unavailable.')
        endpoint_id = sha256(endpoint.encode()).hexdigest()
        uid = user['id']
        with self.community.db() as db:
            if data.get('action') == 'remove':
                db.execute('DELETE FROM reminders WHERE id=? AND user_id=?', (endpoint_id, uid))
            else:
                if data.get('action') != 'subscribe' or not self.public_key:
                    raise APIError('Daily reminders are unavailable.')
                keys = subscription.get('keys')
                if not isinstance(keys, dict) or not all(
                    isinstance(keys.get(name), str) and re.fullmatch(pattern, keys[name])
                    for name, pattern in [('p256dh', r'[A-Za-z0-9_-]{87}=?'), ('auth', r'[A-Za-z0-9_-]{22}={0,2}')]
                ):
                    raise APIError('The browser subscription is invalid.')
                body = json.dumps({'endpoint': endpoint, 'keys': {'p256dh': keys['p256dh'], 'auth': keys['auth']}})
                db.execute('''INSERT INTO reminders(id,user_id,subscription) VALUES(?,?,?)
                    ON CONFLICT(id) DO UPDATE SET
                    sent_day=CASE WHEN reminders.user_id=excluded.user_id THEN reminders.sent_day END,
                    lease_until=NULL,user_id=excluded.user_id,subscription=excluded.subscription''', (endpoint_id, uid, body))
        return {'ok': True}

    def send(self, subscription, body):
        import requests
        from pywebpush import WebPushException, webpush

        class PushSession(requests.Session):
            def request(self, *args, **kwargs):
                kwargs['allow_redirects'] = False
                return super().request(*args, **kwargs)

        try:
            with PushSession() as session:
                response = webpush(subscription, json.dumps({'body': body}), vapid_private_key=self.private_key,
                                   vapid_claims={'sub': 'mailto:dailyaniloop@gmail.com'},
                                   requests_session=session, ttl=3600, timeout=8)
            return response.status_code
        except WebPushException as error:
            return error.response.status_code if error.response is not None else 502

    def deliver(self):
        day = self.daily.today()
        stamp = int(time.time())
        lease = stamp + 1800
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            rows = db.execute('''SELECT id,user_id,subscription FROM reminders
                WHERE (sent_day IS NULL OR sent_day<?) AND (lease_until IS NULL OR lease_until<?)
                ORDER BY sent_day,id LIMIT 50''', (day.isoformat(), stamp)).fetchall()
            db.executemany('UPDATE reminders SET lease_until=? WHERE id=?', [(lease, row['id']) for row in rows])
        for row in rows:
            try:
                with self.community.db() as db:
                    db.execute('BEGIN IMMEDIATE')
                    body = push_body(self.daily.display_streak(db, row['user_id'], day))
                status = self.sender(json.loads(row['subscription']), body) if body else 204
                match = (row['id'], row['user_id'], lease)
                with self.community.db() as db:
                    if status in {404, 410}:
                        db.execute('DELETE FROM reminders WHERE id=? AND user_id=? AND lease_until=?', match)
                    elif 200 <= status < 300:
                        db.execute('UPDATE reminders SET sent_day=?,lease_until=NULL WHERE id=? AND user_id=? AND lease_until=?',
                                   (day.isoformat(), *match))
            except Exception:
                logging.getLogger(__name__).warning('Daily reminder delivery failed and will be retried.')

    def start(self):
        if not self.public_key:
            return
        def loop():
            while not self.stopped.is_set():
                try:
                    self.deliver()
                except Exception:
                    logging.getLogger(__name__).warning('The Daily reminder job failed and will be retried.')
                self.stopped.wait(900)
        self.thread = threading.Thread(target=loop, name='daily-reminders', daemon=True)
        self.thread.start()

    def stop(self):
        self.stopped.set()
