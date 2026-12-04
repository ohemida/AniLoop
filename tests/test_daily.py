from datetime import date, timedelta
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from community import APIError, Community
from daily import Daily
from rewards import Rewards
from rooms import Rooms, STEPS


class DailyTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'daily.sqlite3')
        self.daily = Daily(self.community, Rooms(self.community), Rewards(self.community))
        self.day = date(2026, 12, 3)
        self.daily.today = lambda: self.day
        self.daily.rewards.today = lambda: self.day
        self.user = {'id': 1, 'username': 'One'}
        with self.community.db() as db:
            db.executemany('INSERT INTO users VALUES(?,?,?,0)', [(1, 'One', 'x'), (2, 'Two', 'x')])

    def act(self, category, index, action, **data):
        return self.daily.action(self.user, {'day': self.day.isoformat(), 'category': category, 'index': index,
                                             'action': action, **data})

    def finish(self):
        starting = self.daily.quiz(self.user)
        for category, index in STEPS:
            result = self.act(category, index, 'giveup')
            if index < len(starting['session']['games'][category]['questions']) - 1:
                result = self.act(category, index, 'continue')
        return result

    def test_server_owns_questions_scores_and_rewards(self):
        one = self.daily.quiz(self.user)
        two = self.daily.quiz({'id': 2})
        self.assertEqual(one, two)
        self.assertEqual(one['resetAt'], '2026-12-04T00:00:00+00:00')
        self.assertEqual(one['session']['mode'], 'daily')
        result = self.act('screenshot', 0, 'giveup', score=100000)
        self.assertEqual(result['score'], 0)
        self.assertEqual(self.daily.quiz(self.user)['session']['games']['screenshot']['scores'], [0])
        self.assertEqual(self.daily.quiz({'id': 2})['session']['games']['screenshot']['scores'], [])
        with self.assertRaisesRegex(APIError, 'already finished'):
            self.act('screenshot', 0, 'giveup')
        with self.assertRaisesRegex(APIError, 'new daily'):
            self.daily.action(self.user, {'day': '2026-12-02', 'category': 'screenshot', 'index': 0, 'action': 'continue'})
        self.assertEqual(self.daily.status(self.user)['daily']['current'], 0)

    def test_admin_daily_correction_advances_and_expires_without_changing_scores(self):
        admin = {'id': 2}
        edit = {'action': 'set-streak', 'userId': 1, 'mode': 'daily', 'current': 8, 'best': 12}
        with self.community.db() as db:
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        with self.assertRaisesRegex(APIError, 'Administrator access'):
            self.community.admin_change(self.user, edit)
        with patch.object(Daily, 'today', return_value=self.day):
            self.community.admin_change(admin, edit)
        daily = self.daily.status(self.user)['daily']
        self.assertEqual((daily['current'], daily['best']), (8, 12))
        self.assertTrue(daily['atRisk'])
        self.assertFalse(daily['completedToday'])
        with self.community.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM scores').fetchone()[0], 0)
        result = self.finish()
        self.assertEqual(result['earned'], 100)
        self.assertIn('daily-7', result['unlocked'])
        self.assertEqual(self.daily.status(self.user)['daily']['current'], 9)
        self.day += timedelta(days=2)
        expired = self.daily.status(self.user)['daily']
        self.assertEqual((expired['current'], expired['best']), (0, 12))

    def test_freeze_is_a_consumable_and_does_not_count_as_a_completed_day(self):
        wallet = self.daily.rewards
        with self.assertRaisesRegex(APIError, 'Not enough'):
            wallet.cosmetic(self.user, 'streak-freeze')
        self.finish()
        with self.community.db() as db:
            db.execute('UPDATE wallets SET shards=800 WHERE user_id=1')
        self.assertEqual(wallet.cosmetic(self.user, 'streak-freeze')['freeze']['owned'], 1)
        self.day += timedelta(days=2)
        protected = self.daily.status(self.user)['daily']
        self.assertEqual((protected['current'], protected['freeze']['owned']), (1, 0))
        self.assertEqual(self.daily.status(self.user)['daily'], protected)
        self.finish()
        self.assertEqual(self.daily.status(self.user)['daily']['current'], 2)

    def test_freeze_expires_after_thirty_days(self):
        self.finish()
        with self.community.db() as db:
            db.execute('UPDATE wallets SET shards=800 WHERE user_id=1')
        self.daily.rewards.cosmetic(self.user, 'streak-freeze')
        self.day += timedelta(days=29)
        self.assertEqual(self.daily.status(self.user)['daily']['freeze']['owned'], 1)
        self.day += timedelta(days=1)
        self.assertEqual(self.daily.status(self.user)['daily']['freeze']['owned'], 0)
        self.assertEqual(self.daily.rewards.cosmetic(self.user, 'streak-freeze')['freeze']['owned'], 1)

    def test_freeze_bought_after_a_missed_day_does_not_rescue_it(self):
        self.finish()
        with self.community.db() as db:
            db.execute('UPDATE wallets SET shards=400 WHERE user_id=1')
        self.day += timedelta(days=2)
        self.daily.rewards.cosmetic(self.user, 'streak-freeze')
        late = self.daily.status(self.user)['daily']
        self.assertEqual((late['current'], late['freeze']['owned']), (0, 1))

    def test_streak_counts_only_completed_daily_results_and_survives_a_gap(self):
        one = self.finish()
        self.assertTrue(one['finished'])
        self.assertEqual(one['earned'], 100)
        self.assertEqual(self.daily.status(self.user)['daily']['current'], 1)
        self.day += timedelta(days=1)
        self.assertEqual(self.daily.status(self.user)['daily'], {
            'day': self.day.isoformat(), 'current': 1, 'best': 1, 'atRisk': True, 'completedToday': False,
        })
        archived = self.daily.archive('2026-12-03')
        self.assertTrue(archived['original'])
        self.assertFalse(archived['session']['games']['anidle']['done'])
        self.assertEqual(self.finish()['earned'], 100)
        self.assertEqual(self.daily.status(self.user)['daily']['best'], 2)
        with self.assertRaisesRegex(APIError, 'already finished'):
            self.act('anidle', 0, 'giveup')
        self.day += timedelta(days=2)
        with self.community.db() as db:
            db.execute("INSERT INTO scores(user_id,mode,seed,score,breakdown,created) VALUES(1,'infinity',?,100000,'{}',0)",
                       (self.day.isoformat(),))
        self.assertEqual(self.daily.status(self.user)['daily'], {
            'day': self.day.isoformat(), 'current': 0, 'best': 2, 'atRisk': False, 'completedToday': False,
        })

