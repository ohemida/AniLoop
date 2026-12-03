from datetime import date
from pathlib import Path
import tempfile
import unittest

from community import Community
from daily import Daily
from rewards import Rewards
from rooms import Rooms


class AchievementTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'achievements.sqlite3')
        self.achievements = self.community.achievements
        self.daily = Daily(self.community, Rooms(self.community), Rewards(self.community))
        self.daily.today = lambda: date(2026, 12, 12)
        self.user = {'id': 1}
        with self.community.db() as db:
            db.execute("INSERT INTO users VALUES(1,'One','x',0)")

    def test_one_time_awards_and_archive_days(self):
        with self.community.db() as db:
            unlocked = self.achievements.grant(db, 1, highest={'daily': 7, 'infinity': 25})
            self.assertEqual(set(unlocked), {'daily-7', 'infinity-10', 'infinity-25'})
            self.assertEqual(self.achievements.grant(db, 1, highest={'daily': 7, 'infinity': 25}), [])
            self.assertEqual(db.execute('SELECT shards FROM wallets WHERE user_id=1').fetchone()[0], 200)
            for day in range(1, 11):
                unlocked = self.achievements.grant(db, 1, archive_day=f'2026-12-{day:02d}')
            self.assertEqual(unlocked, ['archive-10'])
            self.assertEqual(self.achievements.grant(db, 1, archive_day='2026-12-10'), [])
            self.assertEqual(self.achievements.load(db, 1)['counts']['archive'], 10)

    def test_anidle_achievement_from_verified_answer(self):
        quiz = self.daily.quiz(self.user)
        target = self.community.catalog[quiz['session']['games']['anidle']['questions'][0]]
        result = self.daily.action(self.user, {
            'day': quiz['day'], 'action': 'answer', 'category': 'anidle', 'index': 0, 'value': target['title'],
        })
        self.assertEqual(result['unlocked'], ['anidle-first'])
        with self.community.db() as db:
            self.assertIn('anidle-first', self.achievements.load(db, 1)['unlocked'])

    def test_party_awards_only_a_unique_winner_on_completion(self):
        rooms = self.daily.rooms
        other = {'id': 2}
        user = {'id': 1, 'username': 'One'}
        with self.community.db() as db:
            db.execute("INSERT INTO users VALUES(2,'Two','x',0)")
        code = rooms.create(user, 'party')['room']['code']
        rooms.join(other, code)
        room = rooms.get(user, code)['room']
        rooms.action(user, code, {'action': 'start', 'revision': room['revision']})
        with self.community.db() as db:
            row, _ = rooms.load(db, code, user)
            row['state']['step'] = 12
            for uid, game in row['state']['players'].items():
                game['games']['anidle']['scores'] = [10000 if uid == '1' else 0]
            rooms.save(db, row)
        room = rooms.get(user, code)['room']
        rooms.action(user, code, {'action': 'next', 'revision': room['revision']})
        with self.community.db() as db:
            self.assertIn('party-win', self.achievements.load(db, 1)['unlocked'])
            self.assertNotIn('party-win', self.achievements.load(db, 2)['unlocked'])

