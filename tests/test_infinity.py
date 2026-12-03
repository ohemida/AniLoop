from pathlib import Path
import tempfile
import unittest

from community import APIError, Community
from daily import Daily
from infinity import Infinity
from rewards import Rewards
from rooms import Rooms


class InfinityTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'infinity.sqlite3')
        self.daily = Daily(self.community, Rooms(self.community), Rewards(self.community))
        self.infinity = Infinity(self.daily)
        self.user = {'id': 1}
        with self.community.db() as db:
            db.executemany('INSERT INTO users VALUES(?,?,?,0)', [(1, 'One', 'x'), (2, 'Two', 'x')])

    def act(self, snapshot, category, action, **data):
        game = snapshot['session']['games'].get(category)
        return self.infinity.play(self.user, {
            'seed': snapshot['session']['seed'], 'revision': snapshot['revision'],
            'category': category, 'index': game['index'] if game else None, 'action': action, **data,
        })

    def correct(self, snapshot, category):
        game = snapshot['session']['games'][category]
        target = self.community.catalog[game['questions'][game['index']]]
        return self.act(snapshot, category, 'answer', value=target['title'])

    def test_best_is_authoritative_private_and_survives_resets(self):
        snapshot = self.infinity.play(self.user)
        first = self.correct(snapshot, 'screenshot')
        self.assertEqual(first['streak'], {'current': 1, 'best': 1})
        with self.assertRaisesRegex(APIError, 'another tab'):
            self.correct(snapshot, 'screenshot')
        second = self.correct(first, 'opening')
        self.assertEqual(second['streak'], {'current': 2, 'best': 2})
        self.assertEqual(self.infinity.play(self.user)['streak'], second['streak'])
        gave_up = self.act(second, 'ending', 'giveup')
        self.assertEqual(gave_up['streak'], {'current': 0, 'best': 2})
        restarted = self.act(gave_up, None, 'restart')
        self.assertNotEqual(restarted['session']['seed'], gave_up['session']['seed'])
        self.assertEqual(self.infinity.status(self.user), {'current': 0, 'best': 2})
        self.assertEqual(self.infinity.status({'id': 2}), {'current': 0, 'best': 0})
        self.assertEqual(self.daily.status(self.user)['daily']['best'], 0)

    def test_anidle_wrong_guesses_and_skips_reset_the_live_streak(self):
        first = self.correct(self.infinity.play(self.user), 'screenshot')
        target = self.community.catalog[first['session']['games']['anidle']['questions'][0]]
        wrong = [a['title'] for a in self.community.catalog.values() if not self.community.same_series(a, target)]
        current = first
        for title in wrong[:3]:
            current = self.act(current, 'anidle', 'answer', value=title)
        self.assertEqual(current['streak'], {'current': 0, 'best': 1})
        current = self.correct(current, 'opening')
        self.assertEqual(current['streak']['current'], 1)
        self.assertEqual(self.act(current, 'anidle', 'skip')['streak'], {'current': 0, 'best': 1})
        current = self.infinity.play(self.user)
        self.assertEqual(self.correct(current, 'anidle')['streak'], {'current': 1, 'best': 1})

