from pathlib import Path
import tempfile
import unittest

from community import APIError, Community
from daily import Daily
from duels import Duels, QUESTION_TIME
from friends import Friends
from rewards import Rewards
from rooms import Rooms


class DuelTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'duels.sqlite3')
        self.clock = 1_000_000
        self.duels = Duels(Daily(self.community, Rooms(self.community), Rewards(self.community)), lambda: self.clock)
        self.friends = Friends(self.community)
        self.a = {'id': 1, 'username': 'One'}
        self.b = {'id': 2, 'username': 'Two'}
        self.c = {'id': 3, 'username': 'Three'}
        with self.community.db() as db:
            db.executemany('INSERT INTO users VALUES(?,?,?,0)', [(p['id'], p['username'], 'x') for p in (self.a, self.b, self.c)])

    def test_quick_match_shared_questions_timeout_and_one_rating_change(self):
        self.assertTrue(self.duels.play(self.a, {'action': 'quick'})['queued'])
        left = self.duels.play(self.b, {'action': 'quick'})['match']
        right = self.duels.play(self.a)['match']
        self.assertEqual(left['game']['questions'], right['game']['questions'])
        self.assertEqual(left['deadline'], self.clock + QUESTION_TIME)
        self.assertIsNone(self.duels.play(self.c)['match'])
        correct = self.community.catalog[right['game']['questions'][0]]['title']
        answer = {'action': 'answer', 'id': right['id'], 'step': 0, 'attempt': 1, 'value': correct, 'score': 999999}
        self.duels.play(self.a, answer)
        self.clock += QUESTION_TIME
        next_turn = self.duels.play(self.b, answer)['match']
        self.assertEqual(next_turn['step'], 1)
        self.assertEqual([p['score'] for p in next_turn['players']], [0, 10000])
        self.clock += 4 * QUESTION_TIME
        finished = self.duels.play(self.b)['match']
        self.assertEqual(finished['winner'], self.a['id'])
        self.assertEqual(finished['ratings']['1'], {'rating': 1016, 'delta': 16})
        self.assertEqual(self.duels.play(self.a)['match']['ratings'], finished['ratings'])
        self.assertEqual([(p['userId'], p['score'], p['rounds']) for p in self.duels.leaderboard()['entries']], [(1, 1016, 1), (2, 984, 1)])

    def test_invites_require_friends_and_acceptance_by_the_invitee(self):
        with self.assertRaisesRegex(APIError, 'accepted friends'):
            self.duels.play(self.a, {'action': 'invite', 'username': 'Two'})
        with self.community.db() as db:
            db.execute("INSERT INTO friendships VALUES(1,2,1,'accepted',0,0)")
        invited = self.duels.play(self.a, {'action': 'invite', 'username': 'Two'})['match']
        self.assertFalse(invited['invited'])
        self.assertTrue(self.duels.play(self.b)['match']['invited'])
        with self.assertRaisesRegex(APIError, 'invited friend'):
            self.duels.play(self.a, {'action': 'accept', 'id': invited['id']})
        game = self.duels.play(self.b, {'action': 'accept', 'id': invited['id']})['match']
        self.assertEqual(game['phase'], 'playing')



class DuelTimeTests(unittest.TestCase):
    setUp = DuelTests.setUp

    def test_time_settings_have_own_queue_rating_and_overview(self):
        from duels import DUEL_TIMES
        self.assertEqual(self.duels.play(self.a, {'action': 'quick', 'time': 'long'})['queuedTime'], 'long')
        # Different settings never meet.
        self.assertEqual(self.duels.play(self.b, {'action': 'quick', 'time': 'bullet'})['queuedTime'], 'bullet')
        match = self.duels.play(self.c, {'action': 'quick', 'time': 'long'})['match']
        self.assertEqual(match['time'], 'long')
        self.assertEqual(match['deadline'], self.clock + DUEL_TIMES['long'])
        self.clock += 5 * DUEL_TIMES['long']
        done = self.duels.play(self.a)['match']
        self.assertEqual(done['phase'], 'complete')
        self.assertEqual(len(done['review']), 5)
        self.assertEqual(set(done['review'][0]['games']), {1, 3})
        self.assertEqual(self.duels.leaderboard('long')['entries'][0]['rounds'], 1)
        self.assertEqual(self.duels.leaderboard('quick')['entries'], [])
        self.assertEqual(self.duels.leaderboard('bullet')['entries'], [])
