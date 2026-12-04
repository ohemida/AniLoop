"""Import public AniList IDs into a private, grouped practice pool."""
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from community import APIError

QUERY = """query ($name: String!, $chunk: Int!) {
  MediaListCollection(userName: $name, type: ANIME, status_in: [CURRENT, COMPLETED], chunk: $chunk, perChunk: 500) {
    hasNextChunk
    lists { entries { mediaId } }
  }
}"""


def fetch_anilist(name, opener=urlopen):
    if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,50}', name):
        raise APIError('Enter a public AniList username.')
    ids = set()
    for chunk in range(1, 23):
        data = json.dumps({'query': QUERY, 'variables': {'name': name, 'chunk': chunk}}).encode()
        request = Request('https://graphql.anilist.co', data=data, headers={'Content-Type': 'application/json'})
        try:
            with opener(request, timeout=10) as response:
                body = json.load(response)
        except HTTPError as error:
            status = error.code
            body = {}
        except (URLError, OSError, ValueError):
            raise APIError('AniList is unavailable. Try again in a few minutes.', 503)
        else:
            errors = body.get('errors') or []
            status = errors[0].get('status') if errors else 200
        if status == 429:
            raise APIError('AniList is limiting requests. Try again in a minute.', 429)
        if status in {403, 404}:
            raise APIError('That AniList account or list is unavailable. Check that the username and list are public.', 404)
        collection = (body.get('data') or {}).get('MediaListCollection')
        if status != 200 or not collection or not isinstance(collection.get('lists'), list):
            raise APIError('AniList could not return that list.', 502)
        for group in collection['lists']:
            ids.update(entry['mediaId'] for entry in group.get('entries', []) if type(entry.get('mediaId')) is int)
        if not collection.get('hasNextChunk'):
            return ids
    raise APIError('That AniList library is too large to import.', 422)


class MyList:
    def __init__(self, community, fetcher=fetch_anilist):
        self.community = community
        self.fetch = fetcher
        self.series = json.loads((Path(__file__).with_name('data') / 'anilist-series.json').read_text(encoding='utf-8'))
        with community.db() as db:
            db.execute('''CREATE TABLE IF NOT EXISTS my_list(
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                pool_ids TEXT NOT NULL
            )''')

    def match(self, ids):
        matches = []
        for anime in self.community.catalog.values():
            members = anime.get('anilistIds') or (self.series.get(anime['id']) if anime.get('seasons') else None)
            if ids.intersection(members or [anime.get('anilistId')]):
                matches.append(anime['id'])
        return matches

    @staticmethod
    def saved(db, uid):
        row = db.execute('SELECT pool_ids FROM my_list WHERE user_id=?', (uid,)).fetchone()
        return json.loads(row['pool_ids']) if row else []

    def get(self, user):
        with self.community.db() as db:
            ids = (self.community.redirects.get(item, item) for item in self.saved(db, user['id']))
            return {'ids': list(dict.fromkeys(item for item in ids if item in self.community.catalog))}

    def change(self, user, data):
        uid = user['id']
        with self.community.db() as db:
            previous = self.saved(db, uid)
        if data.get('action') == 'clear':
            ids = []
        elif data.get('action') == 'import':
            self.community.throttle('anilist:' + str(uid))
            name = data.get('username')
            ids = self.match(self.fetch(name.strip() if isinstance(name, str) else name))
        else:
            raise APIError('Choose an AniList import action.')
        with self.community.db() as db:
            db.execute('BEGIN IMMEDIATE')
            if self.saved(db, uid) != previous:
                raise APIError('The saved list changed in another tab. Try again.', 409)
            if ids:
                db.execute('INSERT INTO my_list VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET pool_ids=excluded.pool_ids',
                           (uid, json.dumps(ids)))
            else:
                db.execute('DELETE FROM my_list WHERE user_id=?', (uid,))
        return {'ids': ids}

