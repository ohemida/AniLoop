from pathlib import Path
import tempfile
import unittest

from challenges import Challenges, HARDCORE_TIME, MODES, themed_entries
from community import APIError, Community
from daily import Daily
from rewards import Rewards
from rooms import Rooms


class ChallengeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'challenge.sqlite3')
        self.clock = 1_000_000
        self.service = Challenges(Daily(self.community, Rooms(self.community), Rewards(self.community)), lambda: self.clock)
        self.user = {'id': 1}
        with self.community.db() as db:
            db.execute("INSERT INTO users VALUES(1,'One','x',0)")

    def test_filtered_challenges_only_show_anime_from_the_selected_pack(self):
        for mode, definition in MODES.items():
            run = self.service.play(self.user, {'action': 'start', 'mode': mode})['run']
            entries = themed_entries(self.community.catalog.values(), definition.get('filters', {}))
            self.assertIn(run['game']['questions'][0], {entry['id'] for entry in entries})
            self.assertEqual(run['deadline'] is not None, mode == 'hardcore')

    def test_timeouts_and_clues_are_enforced_by_the_server(self):
        run = self.service.play(self.user, {'action': 'start', 'mode': 'hardcore'})['run']
        self.assertEqual(run['deadline'], self.clock + HARDCORE_TIME)
        with self.assertRaisesRegex(APIError, 'no clues'):
            self.service.play(self.user, {'action': 'hint', 'seed': run['seed'], 'step': 0, 'attempt': 1, 'number': 1})
        for step in range(5):
            self.clock += HARDCORE_TIME
            run = self.service.play(self.user)['run']
            self.assertTrue(run['review'])
            self.assertIsNone(run['deadline'])
            self.clock += 60_000  # reading the answer costs no time
            self.assertTrue(self.service.play(self.user)['run']['review'])
            run = self.service.play(self.user, {'action': 'next', 'seed': run['seed'], 'step': step})['run']
        finished = run
        self.assertTrue(finished['finished'])
        self.assertEqual(finished['score'], 0)
        self.assertEqual(len(finished['overview']), 5)
        self.service.play(self.user)
        self.assertEqual(self.service.leaderboard('hardcore')['entries'][0]['rounds'], 1)
        self.assertEqual(self.service.leaderboard('shonen')['entries'], [])
