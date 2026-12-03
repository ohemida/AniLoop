from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import unittest

from community import APIError, Community
from daily import Daily
from duels import Duels
from rewards import Rewards
from rooms import Rooms
from wrapped import Wrapped, released_year


class WrappedTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'wrapped.sqlite3')
        self.now = datetime(2027, 12, 2, tzinfo=timezone.utc)
        duels = Duels(Daily(self.community, Rooms(self.community), Rewards(self.community)))
        self.wrapped = Wrapped(self.community, duels, lambda: self.now)
        self.user = {'id': 1, 'username': 'One'}
        stamp = lambda day: int(datetime.fromisoformat(day).replace(tzinfo=timezone.utc).timestamp())
        with self.community.db() as db:
            db.execute("INSERT INTO users VALUES(1,'One','x',0)")
            for mode, seed, created in [('daily', '2026-12-05', '2026-12-05'), ('infinity', 'a', '2027-06-01'),
                                        ('infinity', 'b', '2026-11-30'), ('daily', '2027-12-01', '2027-12-01')]:
                db.execute('INSERT INTO scores(user_id,mode,seed,score,breakdown,created) VALUES(1,?,?,?,?,?)',
                           (mode, seed, 50000, json.dumps({'screenshot': 10000}), stamp(created)))

    def test_release_dates(self):
        self.assertIsNone(released_year(datetime(2026, 12, 4)))
        self.assertEqual(released_year(datetime(2027, 12, 1)), 2027)
        self.assertEqual(released_year(datetime(2028, 5, 1)), 2027)

    def test_only_rows_of_the_aniloop_year(self):
        result = self.wrapped.get(self.user)
        self.assertEqual(result['year'], 2027)
        self.assertEqual(sorted(row['day'] for row in result['rows']), ['2026-12-05', '2027-06-01'])

    def test_previews_are_admin_only(self):
        self.now = datetime(2026, 12, 4, tzinfo=timezone.utc)
        with self.assertRaises(APIError):
            self.wrapped.get(self.user)
        with self.assertRaises(APIError):
            self.wrapped.get(self.user, '2027')
