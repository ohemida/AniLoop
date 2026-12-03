from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest

from community import APIError, Community
from my_list import MyList, fetch_anilist


class MyListTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.community = Community(Path(__file__).resolve().parents[1], Path(folder.name) / 'lists.sqlite3')
        self.user = {'id': 1}
        with self.community.db() as db:
            db.executemany('INSERT INTO users VALUES(?,?,?,0)', [(1, 'One', 'x'), (2, 'Two', 'x')])

    def test_import_saves_only_matched_group_ids_and_can_clear_them(self):
        captured = []
        def fetch(name):
            captured.append(name)
            return {16498, 20958, 1535, -1}

        lists = MyList(self.community, fetch)
        result = lists.change(self.user, {'action': 'import', 'username': ' PublicName '})
        self.assertEqual(captured, ['PublicName'])
        self.assertEqual(set(result['ids']), {'al-16498', 'al-1535'})
        self.assertEqual(lists.get({'id': 2}), {'ids': []})
        with self.community.db() as db:
            data = db.execute('SELECT pool_ids FROM my_list').fetchone()[0]
            self.assertNotIn('PublicName', data)
            self.assertEqual(json.loads(data), result['ids'])
        self.assertEqual(lists.change(self.user, {'action': 'clear'}), {'ids': []})

    def test_provider_pagination_uses_the_two_watching_statuses(self):
        def opener(request, timeout):
            self.assertEqual(request.full_url, 'https://graphql.anilist.co')
            self.assertIsNone(request.get_header('Authorization'))
            payload = json.loads(request.data)
            self.assertIn('[CURRENT, COMPLETED]', payload['query'])
            chunk = payload['variables']['chunk']
            return BytesIO(json.dumps({'data': {'MediaListCollection': {
                'hasNextChunk': chunk == 1, 'lists': [{'entries': [{'mediaId': chunk}, {'mediaId': 5}]}],
            }}}).encode())
        self.assertEqual(fetch_anilist('Player', opener), {1, 2, 5})
        with self.assertRaises(APIError):
            fetch_anilist('Player?token=test', opener)

