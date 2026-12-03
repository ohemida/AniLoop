from datetime import date
from pathlib import Path
import tempfile
import unittest

from community import APIError, Community
from daily import Daily
from reminders import Reminders, endpoint_for
from rewards import Rewards
from rooms import Rooms


class ReminderTests(unittest.TestCase):
    def test_delivery_is_opt_in_once_per_utc_day_and_removes_expired_endpoints(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'push.sqlite3')
        daily = Daily(community, Rooms(community), Rewards(community))
        daily.today = lambda: date(2026, 12, 3)
        deliveries = []

        def send(subscription, body):
            deliveries.append((subscription['endpoint'], body))
            return 410 if subscription['endpoint'].endswith('/expired') else 201

        service = Reminders(daily, send, public_key='fake-test-key')
        user = {'id': 1}
        with community.db() as db:
            db.execute("INSERT INTO users VALUES(1,'One','x',0)")
            db.execute("INSERT INTO scores(user_id,mode,seed,score,breakdown,created) VALUES(1,'daily','2026-12-02',0,'{}',0)")
        keys = {'p256dh': 'A' * 87, 'auth': 'B' * 22}
        service.deliver()
        self.assertEqual(deliveries, [])
        for suffix in ('active', 'expired'):
            subscription = {'endpoint': 'https://fcm.googleapis.com/' + suffix, 'keys': keys}
            service.change(user, {'action': 'subscribe', 'subscription': subscription})
        service.deliver()
        service.deliver()
        self.assertEqual(len(deliveries), 2)
        self.assertTrue(all(body == 'Your 1-day streak is at risk.' for _, body in deliveries))
        with community.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM reminders').fetchone()[0], 1)
        with self.assertRaises(APIError):
            service.change(user, {'action': 'subscribe', 'subscription': {'endpoint': 'https://127.0.0.1/x', 'keys': keys}})
        self.assertIsNone(endpoint_for('https://updates.push.services.mozilla.com@evil.example/post'))
